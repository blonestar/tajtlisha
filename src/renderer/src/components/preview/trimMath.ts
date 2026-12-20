import { clamp } from '../../../../shared/subtitle-geometry';
import type { TrimRange } from '../../../../shared/types/project';

/** Shortest kept range the trim bar allows. */
export const MIN_TRIM_MS = 100;
/** Arrow key step, and the step with Shift held. */
export const KEY_STEP_MS = 100;
export const KEY_STEP_LARGE_MS = 1000;

export type TrimHandle = 'start' | 'end';

/** Returns the trim with one handle moved to `ms`, limited by the other handle, the source and the minimum length. */
export function moveTrimHandle(trim: TrimRange, handle: TrimHandle, ms: number, durationMs: number): TrimRange {
  if (handle === 'start') {
    return { startMs: clamp(ms, 0, trim.endMs - MIN_TRIM_MS), endMs: trim.endMs };
  }

  return { startMs: trim.startMs, endMs: clamp(ms, trim.startMs + MIN_TRIM_MS, durationMs) };
}

/** Source time under a pointer x position inside the track. */
export function msFromClientX(clientX: number, rect: { left: number; width: number }, durationMs: number): number {
  const width = rect.width > 0 ? rect.width : 1;
  const ratio = clamp((clientX - rect.left) / width, 0, 1);
  return Math.round(ratio * durationMs);
}

/** Position of a source time along the track, in percent. */
export function timeToPercent(ms: number, durationMs: number): number {
  return durationMs > 0 ? clamp(ms / durationMs, 0, 1) * 100 : 0;
}

const TICK_STEPS_MS = [500, 1000, 2000, 5000, 10000, 30000, 60000];

/** Smallest "nice" tick step that leaves at least `minSpacingPx` between labels. */
export function pickTickStep(durationMs: number, trackWidthPx: number, minSpacingPx = 64): number {
  if (durationMs <= 0 || trackWidthPx <= 0) return TICK_STEPS_MS[TICK_STEPS_MS.length - 1];

  const pxPerMs = trackWidthPx / durationMs;
  return TICK_STEPS_MS.find((step) => step * pxPerMs >= minSpacingPx) ?? TICK_STEPS_MS[TICK_STEPS_MS.length - 1];
}

/** Tick positions from 0 up to the duration, every `stepMs`. */
export function ticksFor(durationMs: number, stepMs: number): number[] {
  const ticks: number[] = [];
  for (let ms = 0; ms <= durationMs && ticks.length < 1000; ms += stepMs) {
    ticks.push(ms);
  }
  return ticks;
}

/** Bound a drag to the gap between adjacent captions. Preserve duration for whole-block moves. */
export function dragCaption(row: TrimRange, edge: TrimHandle | 'move', delta: number, bounds: TrimRange): TrimRange {
  const length = row.endMs - row.startMs;
  const min = Math.min(length, MIN_TRIM_MS);
  if (length <= 0 || bounds.endMs - bounds.startMs < min) return row;
  if (edge === 'move') {
    if (bounds.endMs - bounds.startMs < length) return row;
    const startMs = clamp(row.startMs + delta, bounds.startMs, bounds.endMs - length);
    return { startMs, endMs: startMs + length };
  }
  if (edge === 'start') {
    if (row.endMs - min < bounds.startMs) return row;
    return { startMs: clamp(row.startMs + delta, bounds.startMs, row.endMs - min), endMs: row.endMs };
  }
  if (row.startMs + min > bounds.endMs) return row;
  return { startMs: row.startMs, endMs: clamp(row.endMs + delta, row.startMs + min, bounds.endMs) };
}

/** Nearby transitions between quiet and audible bins. Snap only within the visual tolerance. */
export function snapTime(ms: number, duration: number, peaks: Uint8Array, tolerance: number): number {
  if (!peaks.length || duration <= 0 || tolerance <= 0) return ms;
  const unit = duration / peaks.length;
  const pos = Math.round(ms / unit);
  const radius = Math.ceil(tolerance / unit);
  for (let n = 0; n <= radius; n++) {
    for (const i of [pos - n, pos + n]) {
      if (i > 0 && i < peaks.length && (peaks[i] > 3) !== (peaks[i - 1] > 3) && Math.abs(ms - i * unit) <= tolerance) {
        return Math.round(i * unit);
      }
    }
  }
  return ms;
}
