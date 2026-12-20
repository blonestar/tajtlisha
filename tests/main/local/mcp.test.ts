import { describe, expect, it } from 'vitest';
import { parseRequest } from '../../../src/shared/types/mcp';

describe('MCP allowlist', () => {
  it('rejects credential, filesystem and arbitrary IPC operations', () => {
    for (const name of ['connectProvider', 'settings:update', 'read_file', '__proto__', 'constructor']) {
      expect(() => parseRequest(name, {})).toThrow('Unknown tool');
    }
    expect(() => parseRequest('update_settings', { version: 'v', aiConnector: { apiKey: 'mock-only' } })).toThrow();
    expect(() => parseRequest('update_settings', { version: 'v', aiConnector: { enabledProviders: { claude_code_cli: true } } })).toThrow();
    expect(() => parseRequest('export_project', {
      version: 'v', originalSrt: true, translationSrt: false, video: 'none', overwritePolicy: 'overwrite'
    })).toThrow();
  });

  it('does not expose raw source or document replacement actions', () => {
    for (const type of ['source/set', 'source/updateUrl', 'project/replace', 'project/commit']) {
      expect(() => parseRequest('edit_project', { version: 'v', edits: [{ type }] })).toThrow();
    }
  });

  it('requires a version and checks style, timing and caption limits', () => {
    expect(() => parseRequest('open_video', { path: '/clip.mp4' })).toThrow();
    for (const edit of [
      { type: 'style/set', patch: { textColor: 'red' } },
      { type: 'caption/insert', atMs: -100 },
      { type: 'caption/update', id: 'c', patch: { translation: 'x'.repeat(2001) } }
    ]) expect(() => parseRequest('edit_project', { version: 'v', edits: [edit] })).toThrow();
  });
});
