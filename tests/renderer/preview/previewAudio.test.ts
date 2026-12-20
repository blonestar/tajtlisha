import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PREVIEW_AUDIO,
  PREVIEW_AUDIO_STORAGE_KEY,
  loadPreviewAudio,
  savePreviewAudio,
  toggleMute,
  withVolume
} from '../../../src/renderer/src/components/preview/previewAudio';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value)
  };
}

describe('preview audio', () => {
  it('mutes and unmutes back to the same volume', () => {
    const muted = toggleMute({ volume: 0.3, muted: false });
    expect(muted).toEqual({ volume: 0.3, muted: true });
    expect(toggleMute(muted)).toEqual({ volume: 0.3, muted: false });
  });

  it('unmutes to an audible level when the slider was at zero', () => {
    expect(toggleMute({ volume: 0, muted: false })).toEqual({ volume: 0.5, muted: false });
  });

  it('unmutes when the slider is moved above zero and clamps the value', () => {
    expect(withVolume({ volume: 0.4, muted: true }, 0.8)).toEqual({ volume: 0.8, muted: false });
    expect(withVolume({ volume: 0.4, muted: false }, 3)).toEqual({ volume: 1, muted: false });
  });

  it('remembers the level across loads and ignores damaged values', () => {
    const storage = memoryStorage();
    savePreviewAudio(storage, { volume: 0.25, muted: true });
    expect(loadPreviewAudio(storage)).toEqual({ volume: 0.25, muted: true });

    expect(loadPreviewAudio(memoryStorage({ [PREVIEW_AUDIO_STORAGE_KEY]: '{not json' }))).toEqual(DEFAULT_PREVIEW_AUDIO);
    expect(loadPreviewAudio(memoryStorage({ [PREVIEW_AUDIO_STORAGE_KEY]: '{"volume":9,"muted":"yes"}' }))).toEqual({
      volume: 1,
      muted: false
    });
    expect(loadPreviewAudio(undefined)).toEqual(DEFAULT_PREVIEW_AUDIO);
  });
});
