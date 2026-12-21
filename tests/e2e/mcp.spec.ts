import { test, expect, _electron as electron } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

test('MCP drives the open editor, reviews a frame and exports the corrected Serbian subtitles', async () => {
  test.setTimeout(90000);
  const dir = mkdtempSync(join(tmpdir(), 'tajtlisha-mcp-test-'));
  const path = join(dir, 'clip with spaces.mp4');
  const env = { ...process.env, TAJTLISHA_USER_DATA_DIR: dir };
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:size=320x180:rate=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '3', '-c:v', 'libx264', '-c:a', 'aac', path]);
  const original = readFileSync(path);
  const app = await electron.launch({ args: [resolve('.')], env });
  const client = new Client({ name: 'editor-test', version: '1' });
  try {
    const page = await app.firstWindow();
    await expect(page.locator('.empty-card')).toBeVisible();
    // Isolated profile, real extraction and provider adapters, no paid API calls.
    await app.evaluate(({ safeStorage }) => {
      safeStorage.isEncryptionAvailable = () => true;
      safeStorage.encryptString = () => Buffer.from('fixture');
      safeStorage.decryptString = () => 'mock-only';
      globalThis.fetch = async (url, init) => {
        if (String(url).endsWith('/audio/transcriptions') && init?.body instanceof FormData && init.body.has('file')) {
          return Response.json({ language: 'english', text: 'Hello!', words: [{ word: 'Hello!', start: 0.2, end: 1.7 }] });
        }
        if (String(url).endsWith('/responses')) {
          const { input } = JSON.parse(String(init?.body));
          const { items } = JSON.parse(input[1].content);
          return Response.json({ output_text: JSON.stringify({ items: items.map(({ id }: { id: string }) => ({ id, text: 'Zdravo!' })) }) });
        }
        throw new Error('Unexpected request');
      };
    });
    await page.evaluate(() => window.tajtlisha.ai.connectProvider({ providerId: 'openai', authMode: 'api_key', secret: 'mock-only' }));
    await page.reload();
    await expect(page.locator('.empty-card')).toBeVisible();
    const setup = await page.evaluate(() => window.tajtlisha.editor.diagnostics());
    expect(setup).toMatchObject({ connections: 0, lastConnected: null, calls: [] });
    expect(setup).not.toHaveProperty('args');
    expect(setup).not.toHaveProperty('command');
    async function openMcp() {
      await page.getByRole('button', { name: /^(Settings|Podešavanja|Подешавања)$/ }).click({ force: true });
      await page.getByRole('button', { name: 'MCP', exact: true }).click({ force: true });
    }
    await openMcp();
    await expect(page.locator('.mcp-section > p').first()).toContainText('Model Context Protocol');
    const guide = page.locator('.mcp-guide');
    await guide.locator('summary').click({ force: true });
    await expect(guide.locator('pre')).toContainText('get_state');
    const prompt = await guide.locator('pre').innerText();
    expect(prompt).not.toContain(process.cwd());
    expect(prompt).not.toMatch(/\/home\/|\/Users\/|[A-Z]:\\/i);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (text: string) => { document.body.dataset.copied = text; }
      } });
    });
    const example = page.locator('.mcp-example');
    await example.locator('button').click({ force: true });
    await expect(page.locator('body')).toHaveAttribute('data-copied', await example.locator('blockquote').innerText());
    await page.locator('.settings-section .btn-primary').click({ force: true });
    await expect(page.locator('body')).toHaveAttribute('data-copied', prompt);
    await guide.locator('button').click({ force: true });
    const copiedConfig = await page.locator('body').getAttribute('data-copied');
    expect(JSON.parse(copiedConfig!)).toEqual({ mcpServers: { tajtlisha: { command: 'tajtlisha', args: ['--mcp-stdio'] } } });
    expect(prompt).toContain(copiedConfig);
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [resolve('out/main/mcp.js')], env: env as Record<string, string>
    }));
    expect((await client.listTools()).tools.map(tool => tool.name)).toContain('run_ai');
    async function call(name: string, args = {}) {
      const reply = await client.callTool({ name, arguments: args });
      const item = (reply.content as Array<{ text: string }>)[0];
      expect(reply.isError, item.text).toBeFalsy();
      return JSON.parse(item.text);
    }
    async function finish() {
      await expect.poll(async () => (await call('get_state')).operation?.outcome?.status, { timeout: 12000 }).toBe('done');
      return call('get_state');
    }
    const [config, initial] = await Promise.all([call('get_settings'), call('get_state')]);
    expect(initial.version).toBe(config.version);
    await expect(page.locator('.mcp-call')).toHaveCount(2);
    await expect(page.locator('.mcp-call').first()).toContainText('get_state');
    await page.keyboard.press('Escape');
    await expect(page.locator('.mcp-connected')).toBeVisible();
    expect(JSON.stringify(config)).not.toMatch(/mock-only|maskedCredential/);
    const { version } = await call('open_video', { version: config.version, path, targetLanguage: 'sr-Latn' });
    await expect(page.locator('video')).toBeVisible();
    const trimmed = await call('edit_project', { version, edits: [
      { type: 'trim/set', startMs: 500, endMs: 2800 },
      { type: 'project/setVideoContext', videoContext: 'A greeting' },
      { type: 'style/applyPreset', presetId: 'box' }
    ] });
    await call('run_ai', { version: trimmed.version, task: 'transcribe' });
    const transcript = await finish();
    const calls = await page.evaluate(async () => (await window.tajtlisha.editor.diagnostics()).calls);
    expect(calls).toContainEqual(expect.objectContaining({ name: 'run_ai', task: 'transcribe', status: 'accepted' }));
    await expect(page.locator('textarea[data-column=original]')).toHaveValue('Hello!');
    await call('run_ai', { version: transcript.version, task: 'translate' });
    const translated = await finish();
    const field = page.locator('textarea[data-column=translation]');
    await expect(field).toHaveValue('Zdravo!');
    await field.fill('Ručna izmena');
    const rows = await call('get_captions', { includeWords: true });
    expect(rows.captions[0].translation).toBe('Ručna izmena');
    const edits = [{ type: 'caption/update', id: rows.captions[0].id, patch: { translation: 'Dobar dan!' } }];
    expect((await client.callTool({ name: 'edit_project', arguments: { version: translated.version, edits } })).isError).toBe(true);
    const fixed = await call('edit_project', { version: rows.version, edits });
    await expect(field).toHaveValue('Dobar dan!');
    await call('playback', { version: fixed.version, atMs: 1100, playing: false });
    const frame = await client.callTool({ name: 'preview_frame', arguments: { version: fixed.version, atMs: 1100 } });
    expect(frame.content).toMatchObject([{ type: 'image', mimeType: 'image/png', data: expect.stringMatching(/^iVBOR/) }]);
    const undone = await call('history', { version: fixed.version, action: 'undo' });
    await expect(field).toHaveValue('Ručna izmena');
    const restored = await call('history', { version: undone.version, action: 'redo' });
    await expect(field).toHaveValue('Dobar dan!');
    await call('save_project', restored);
    await call('export_project', { version: restored.version, originalSrt: true, translationSrt: true, video: 'translation' });
    const result = await finish();
    const files: Array<{ kind: string; path: string }> = result.operation.outcome.value.files;
    expect(files).toHaveLength(3);
    const srt = readFileSync(files.find(file => file.kind === 'translation_srt')!.path, 'utf8');
    expect(srt).toContain('Dobar dan!');
    expect(srt).toContain('00:00:00,200');
    expect(readFileSync(path)).toEqual(original);
    const video = files.find(file => file.kind === 'video')!.path;
    expect(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', video], { encoding: 'utf8' })).toContain('video');
    // Cancel an in-flight re-transcription and keep the corrected track.
    await app.evaluate(() => {
      globalThis.fetch = async (_url, init) => new Promise<Response>((_, reject) => {
        const abort = () => reject(new DOMException('Canceled', 'AbortError'));
        if (init?.signal?.aborted) abort();
        else init?.signal?.addEventListener('abort', abort, { once: true });
      });
    });
    await call('run_ai', { version: result.version, task: 'transcribe', replaceExisting: true });
    await expect.poll(async () => (await call('get_state')).job?.stage).toBe('transcribing');
    await openMcp();
    const activity = page.locator('.mcp-activity');
    await expect(activity).toHaveText(/Transcribing|Transkripcija|Транскрипција/);
    await call('cancel_job', { jobId: (await call('get_state')).job.id });
    await expect.poll(async () => (await call('get_state')).operation?.outcome?.status).toBe('canceled');
    await expect(field).toHaveValue('Dobar dan!');

    await expect(activity).toHaveAttribute('data-active', 'false');
    await page.keyboard.press('Escape');
    const previous = join(dir, 'projects', result.id + '.json');
    await call('open_video', { version: result.version, path });
    const next = await call('get_state');
    expect(next.id).not.toBe(result.id);
    await call('save_project', { version: next.version });
    expect(JSON.parse(readFileSync(previous, 'utf8')).captions[0].translation).toBe('Dobar dan!');
    await client.close();
    await expect(page.locator('.mcp-connected')).toHaveCount(0);
    const log = await page.evaluate(() => window.tajtlisha.editor.diagnostics());
    expect(log.connections).toBe(0);
    expect(log.lastConnected).toBeGreaterThan(0);
    expect(log.calls.length).toBeLessThanOrEqual(30);
    expect(log.calls[0]).toMatchObject({ name: 'save_project', status: 'accepted' });
    expect(JSON.stringify(log.calls)).not.toMatch(/mock-only|clip with spaces|Dobar dan/);
    const closeVideo = /^(Close video|Zatvori video|Затвори видео)$/;
    await page.getByRole('button', { name: closeVideo }).click({ force: true });
    await page.getByRole('dialog').getByRole('button', { name: closeVideo }).click({ force: true });
    await expect(page.locator('.empty-card')).toBeVisible();
    await page.reload();
    await expect(page.locator('.empty-card')).toBeVisible();
  } finally {
    await client.close();
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
