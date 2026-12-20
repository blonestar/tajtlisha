import { describe, expect, it } from 'vitest';
import { editedProject } from '../../../src/renderer/src/hooks/editorEdits';
import { rowsNeedingTranslation } from '../../../src/renderer/src/state/selectors';
import { makeProject } from './fixtures';

describe('agent edits', () => {
  it('leaves the whole project untouched when a later edit is invalid', () => {
    const project = makeProject();
    expect(() => editedProject(project, { name: 'edit_project', args: { version: 'v', edits: [
      { type: 'caption/update', id: 'c1', patch: { translation: 'Hi' } },
      { type: 'caption/update', id: 'c2', patch: { endMs: 1000 } }
    ] } })).toThrow();
    expect(project.captions[0].translation).toBe('Hello everyone');
  });

  it('marks corrected originals stale and preserves manual translations when translating again', () => {
    const project = editedProject(makeProject(), { name: 'edit_project', args: { version: 'v', edits: [
      { type: 'caption/update', id: 'c1', patch: { original: 'Dobar dan' } },
      { type: 'caption/update', id: 'c2', patch: { translation: 'Today we are off to the seaside.' } }
    ] } });
    expect(rowsNeedingTranslation(project)).toEqual(['c1']);
  });

  it('keeps prior-language rows stale until the agent has translated the entire track', () => {
    const project = makeProject({ targetLanguage: 'sr-Cyrl' });
    const first = { type: 'caption/update' as const, id: 'c1', patch: { translation: 'Здраво свима' } };
    const partial = editedProject(project, { name: 'edit_project', args: { version: 'v', edits: [first] } });
    expect(rowsNeedingTranslation(partial)).toContain('c2');
    const completed = editedProject(project, { name: 'edit_project', args: { version: 'v', edits: [
      first, { type: 'caption/update', id: 'c2', patch: { translation: 'Данас идемо на море' } }
    ] } });
    expect(rowsNeedingTranslation(completed)).toEqual([]);
  });

  it('does not carry over transcription metadata when importing a new timed track', () => {
    const project = makeProject({ transcription: { providerId: 'openai', timingSource: 'word' } });
    const imported = editedProject(project, { name: 'replace_captions', args: {
      version: 'v', sourceLanguage: 'de', captions: [{ startMs: 100, endMs: 1200, original: 'Hallo', translation: 'Hello' }]
    } });
    expect(imported.transcription).toBeUndefined();
    expect(imported.sourceLanguage).toBe('de');
    expect(rowsNeedingTranslation(imported)).toEqual([]);
  });
});
