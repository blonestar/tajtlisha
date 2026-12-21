import { afterEach, describe, expect, it, vi } from 'vitest';
import { CursorCliProvider, CursorProvider } from '../../../src/main/ai/cursor-provider';
import { MemoryCredentialStore } from '../../../src/main/credentials/memory-credential-store';
import { fakeRunner, installedResolveDeps, ok, failed } from './local-cli-fakes';

const summary = { systemPrompt: 'Summarize', transcript: 'private text' };
const translation = {
  sourceLanguage: 'en', targetLanguage: 'sr-Latn', maxLinesPerCaption: 2 as const, maxCharsPerLine: 42,
  items: [{ id: 'one', text: 'Hello' }]
};
const answer = { items: [{ id: 'one', text: 'Zdravo' }] };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Cursor CLI', () => {
  it('checks JSON login state even on exit zero and does not copy account data', async () => {
    const fake = fakeRunner(() => ok('{"isAuthenticated":false,"message":"private"}'));
    const cli = new CursorCliProvider({ ...fake, resolveDeps: installedResolveDeps('cursor-agent') });
    expect(await cli.testConnection()).toEqual({ ok: false, checkedAt: expect.any(String), providerId: 'cursor_cli' });
    expect(fake.calls[0].args).toEqual(['status', '--format', 'json']);
  });

  it('verifies the generic agent command before sending any data', async () => {
    const fake = fakeRunner(() => ok('Other Agent'));
    const cli = new CursorCliProvider({ ...fake, resolveDeps: installedResolveDeps('agent') });
    await expect(cli.summarizeText(summary)).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONNECTED' });
    expect(fake.calls.map(call => call.args)).toEqual([['--help']]);
  });

  it('discovers models and uses Ask with stdin and the selected model', async () => {
    const fake = fakeRunner(({ args }) => {
      if (args[0] === '--help') return ok('Start the Cursor Agent');
      if (args[0] === 'models') return ok('Available models\nfoo - Foo (current)\nTip: use --model');
      return ok(JSON.stringify(answer));
    });
    const cli = new CursorCliProvider({ ...fake, resolveDeps: installedResolveDeps('agent') });
    expect(await cli.listModels('translation')).toEqual([{ id: 'foo', label: 'Foo (current)', capability: 'translation', available: true }]);
    expect(await cli.translateTexts({ ...translation, modelId: 'foo' })).toEqual(answer.items);
    expect(fake.calls.at(-1)).toMatchObject({
      args: ['--print', '--mode', 'ask', '--output-format', 'text', '--model', 'foo'],
      stdin: expect.stringContaining('Hello')
    });
  });

  it('keeps stderr private', async () => {
    const fake = fakeRunner(() => failed('Authentication required. private'));
    const cli = new CursorCliProvider({ ...fake, resolveDeps: installedResolveDeps('cursor-agent') });
    await expect(cli.summarizeText(summary)).rejects.toMatchObject({ code: 'PROVIDER_AUTH_FAILED', detail: expect.not.stringContaining('private') });
  });
});

const base = 'https://api.cursor.com/v1';
const created = { agent: { id: 'bc-test' }, run: { id: 'run-test', status: 'CREATING' } };
async function cloud() {
  const credentialStore = new MemoryCredentialStore();
  await credentialStore.set({ providerId: 'cursor', authMode: 'api_key', secret: 'fake-key' });
  return new CursorProvider({ credentialStore });
}

describe('Cursor Cloud Agents v1', () => {
  it('loads models, creates without a repo, polls and archives', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ items: [{ id: 'foo', displayName: 'Foo' }] }))
      .mockResolvedValueOnce(Response.json(created))
      .mockResolvedValueOnce(Response.json({ status: 'RUNNING' }))
      .mockResolvedValueOnce(Response.json({ status: 'FINISHED', result: JSON.stringify(answer) }))
      .mockResolvedValueOnce(Response.json({}));
    vi.stubGlobal('fetch', fetchMock);
    const api = await cloud();
    expect(await api.listModels('summary')).toEqual([{ id: 'foo', label: 'Foo', capability: 'summary', available: true }]);
    const result = api.polishTexts({ ...translation, language: 'en', mode: 'conservative', modelId: 'foo' });
    await vi.advanceTimersByTimeAsync(3100);
    expect(await result).toEqual(answer.items);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      base + '/models', base + '/agents', base + '/agents/bc-test/runs/run-test',
      base + '/agents/bc-test/runs/run-test', base + '/agents/bc-test/archive'
    ]);
    const init = fetchMock.mock.calls[1][1]!;
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer fake-key');
    expect(JSON.parse(String(init.body))).toEqual({ name: 'Tajtlisha', model: { id: 'foo' }, prompt: { text: expect.stringContaining('Hello') } });
  });

  it('cancels the remote run and archives even when local polling is aborted', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(created)).mockImplementationOnce(async () => {
      controller.abort();
      return Response.json({ status: 'RUNNING' });
    }).mockImplementation(async () => Response.json({}));
    vi.stubGlobal('fetch', fetchMock);
    await expect((await cloud()).summarizeText({ ...summary, signal: controller.signal })).rejects.toMatchObject({ code: 'JOB_CANCELED' });
    expect(fetchMock.mock.calls.slice(2).map(([url]) => url)).toEqual([
      base + '/agents/bc-test/runs/run-test/cancel', base + '/agents/bc-test/archive'
    ]);
  });

  it('rejects failed runs and never treats partial output as a summary', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(created))
      .mockResolvedValueOnce(Response.json({ status: 'ERROR', result: 'partial' })).mockResolvedValueOnce(Response.json({})));
    await expect((await cloud()).summarizeText(summary)).rejects.toMatchObject({ code: 'PROVIDER_REQUEST_FAILED' });
  });
});
