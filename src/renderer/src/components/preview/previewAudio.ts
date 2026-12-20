export const PREVIEW_AUDIO_STORAGE_KEY = 'tajtlisha.previewAudio.v1';

/** Preview loudness. Volume is 0..1 and is kept while muted, so unmuting restores it. */
export type PreviewAudio = { volume: number; muted: boolean };

export const DEFAULT_PREVIEW_AUDIO: PreviewAudio = { volume: 1, muted: false };

/** Volume an unmute restores when the slider was dragged down to zero. */
const UNMUTE_VOLUME = 0.5;

type AudioStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function browserStorage(): AudioStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function clampVolume(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : DEFAULT_PREVIEW_AUDIO.volume;
}

/** Silent when muted or at zero volume; the button and icon follow this, not the raw flag. */
export function isSilent(audio: PreviewAudio): boolean {
  return audio.muted || audio.volume === 0;
}

export function toggleMute(audio: PreviewAudio): PreviewAudio {
  if (!isSilent(audio)) return { ...audio, muted: true };
  return { muted: false, volume: audio.volume === 0 ? UNMUTE_VOLUME : audio.volume };
}

/** Moving the slider is a request to hear the clip, so any volume above zero unmutes. */
export function withVolume(audio: PreviewAudio, value: number): PreviewAudio {
  const volume = clampVolume(value);
  return { volume, muted: volume === 0 ? audio.muted : false };
}

export function loadPreviewAudio(storage: AudioStorage | undefined): PreviewAudio {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(PREVIEW_AUDIO_STORAGE_KEY) ?? 'null');
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_PREVIEW_AUDIO };
    const { volume, muted } = parsed as Record<string, unknown>;
    return {
      volume: typeof volume === 'number' ? clampVolume(volume) : DEFAULT_PREVIEW_AUDIO.volume,
      muted: muted === true
    };
  } catch {
    return { ...DEFAULT_PREVIEW_AUDIO };
  }
}

export function savePreviewAudio(storage: AudioStorage | undefined, audio: PreviewAudio): void {
  try {
    storage?.setItem(PREVIEW_AUDIO_STORAGE_KEY, JSON.stringify(audio));
  } catch {
    // Not remembered; the volume still applies for this session.
  }
}
