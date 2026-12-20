import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Waveform } from './Waveform';
import { clamp } from '../../../../shared/subtitle-geometry';
import type { TrimRange } from '../../../../shared/types/project';
import { formatSeconds, formatTimecode, parseTimecode } from '../../utils/time';
import {
  KEY_STEP_LARGE_MS,
  KEY_STEP_MS,
  MIN_TRIM_MS,
  dragCaption,
  snapTime,
  moveTrimHandle,
  msFromClientX,
  pickTickStep,
  ticksFor,
  timeToPercent,
  type TrimHandle
} from './trimMath';
import './preview.css';

export type TrimBarCaption = {
  id: string;
  startMs: number;
  endMs: number;
  hasIssue?: boolean;
  text?: string;
};

export type TrimBarProps = {
  /** Length of the whole source video. */
  durationMs: number;
  trim: TrimRange;
  currentTimeMs: number;
  captions: TrimBarCaption[];
  selectedCaptionId?: string | null;
  onTrimChange: (range: TrimRange) => void;
  onSeek: (ms: number) => void;
  peaks?: Uint8Array | null;
  zoom?: number;
  snapping?: boolean;
  trimming?: boolean;
  onZoom?: (direction: number) => void;
  onTiming?: (id: string, range: TrimRange) => void;
  onReplay?: (id: string) => void;
  onSelectCaption?: (id: string) => void;
};

/**
 * Trim range over the whole source: dimmed outside the kept range, two
 * draggable and keyboard-adjustable handles, a playhead and caption blocks.
 * Timecode fields below the track edit the same range.
 */
export function TrimBar({
  durationMs,
  trim,
  currentTimeMs,
  captions,
  selectedCaptionId = null,
  onTrimChange,
  onSeek,
  peaks,
  zoom = 1,
  snapping,
  trimming = true,
  onZoom,
  onTiming,
  onReplay,
  onSelectCaption
}: TrimBarProps) {
  const { t } = useTranslation();
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<TrimHandle | null>(null);
  const [trackWidth, setTrackWidth] = useState(0);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return undefined;

    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width !== undefined) setTrackWidth(width);
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, []);

  const viewport = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<(TrimRange & { id: string }) | null>(null);
  const drag = useRef<{ x: number; edge: TrimHandle | 'move' } | null>(null);
  const suppressClick = useRef(false);
  const duration = Math.max(0, durationMs);
  const pct = (ms: number) => timeToPercent(ms, duration);
  const tickStep = pickTickStep(duration, trackWidth);
  const ticks = ticksFor(duration, tickStep);
  const keptLengthMs = Math.max(0, trim.endMs - trim.startMs);

  const selected = captions.find((row) => row.id === selectedCaptionId);
  useEffect(() => {
    const el = viewport.current;
    if (!el || !trackWidth || !duration) return;
    const x = (currentTimeMs * trackWidth) / duration;
    if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth) el.scrollLeft = x - el.clientWidth / 2;
  }, [currentTimeMs, duration, trackWidth]);

  function moveBlock(event: PointerEvent, caption: TrimBarCaption, index: number) {
    if (!drag.current || !trackWidth || !onTiming) return;
    const { x, edge } = drag.current;
    if (!suppressClick.current && Math.abs(event.clientX - x) < 3) return;
    suppressClick.current = true;
    let delta = Math.round(((event.clientX - x) * duration) / trackWidth);
    if (snapping && peaks?.length && !event.altKey) {
      const origin = edge === 'end' ? caption.endMs : caption.startMs;
      delta = snapTime(origin + delta, duration, peaks, Math.min(150, (8 * duration) / trackWidth)) - origin;
    }
    const range = dragCaption(caption, edge, delta, {
      startMs: Math.max(trim.startMs, captions[index - 1]?.endMs ?? 0),
      endMs: Math.min(trim.endMs, captions[index + 1]?.startMs ?? duration)
    });
    setDraft({ id: caption.id, startMs: range.startMs, endMs: range.endMs });
  }

  const timeAt = (clientX: number): number | null => {
    const rect = trackRef.current?.getBoundingClientRect();
    return rect ? msFromClientX(clientX, rect, duration) : null;
  };

  const commit = (next: TrimRange) => {
    if (next.startMs === trim.startMs && next.endMs === trim.endMs) return;
    onTrimChange(next);
  };

  const handlePointerDown = (handle: TrimHandle) => (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    dragRef.current = handle;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const handle = dragRef.current;
    if (!handle) return;

    const ms = timeAt(event.clientX);
    if (ms === null) return;
    commit(moveTrimHandle(trim, handle, ms, duration));
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const handleKeyDown = (handle: TrimHandle) => (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;

    event.preventDefault();
    const step = event.shiftKey ? KEY_STEP_LARGE_MS : KEY_STEP_MS;
    const direction = event.key === 'ArrowLeft' ? -1 : 1;
    const current = handle === 'start' ? trim.startMs : trim.endMs;
    commit(moveTrimHandle(trim, handle, current + direction * step, duration));
  };

  // Plain clicks on the track seek. Clicks on handles and caption blocks are handled by those controls.
  const handleTrackClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (target instanceof Element && target.closest('[data-track-control]')) return;

    const ms = timeAt(event.clientX);
    if (ms !== null) onSeek(ms);
  };

  return (
    <div className="trim-bar" role="group" aria-label={t('preview.trimRange')}>
      <div
        className="timeline-scroll"
        ref={viewport}
        onWheel={(e) => {
          if (e.deltaY && !e.shiftKey) onZoom?.(Math.sign(-e.deltaY));
        }}
      >
        <div className="timeline-content" style={{ width: `${zoom * 100}%` }}>
          <div className="trim-ruler" aria-hidden="true">
            {ticks.map((ms) => (
              <span key={ms} className="trim-tick" style={{ left: `${pct(ms)}%` }}>
                {formatTimecode(ms).replace(/\.0$/, '')}
              </span>
            ))}
          </div>

          <div
            ref={trackRef}
            className="trim-track"
            onClick={handleTrackClick}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {peaks !== undefined && (
              <Waveform
                peaks={peaks}
                width={trackWidth}
                start={(selected?.startMs ?? 0) / duration}
                end={(selected?.endMs ?? 0) / duration}
              />
            )}
            <div className="trim-dim" style={{ left: 0, width: `${pct(trim.startMs)}%` }} />
            <div className="trim-dim" style={{ left: `${pct(trim.endMs)}%`, right: 0 }} />

            {(trimming || !captions.length) && (
              <div
                className="trim-selection"
                style={{ left: pct(trim.startMs) + '%', width: pct(keptLengthMs) + '%' }}
              />
            )}
            {captions.map((caption, index) => {
              const block = draft?.id === caption.id ? draft : caption;
              const selected = caption.id === selectedCaptionId;
              const label = t('preview.captionBlock', { time: formatTimecode(caption.startMs) });
              return (
                <button
                  key={caption.id}
                  type="button"
                  data-track-control
                  aria-label={label}
                  aria-pressed={selected}
                  title={caption.text || label}
                  className={caption.hasIssue ? 'trim-caption is-issue' : 'trim-caption'}
                  style={{
                    left: `${pct(block.startMs)}%`,
                    width: `${Math.max(0, pct(block.endMs) - pct(block.startMs))}%`
                  }}
                  onPointerDown={(event) => {
                    if (!onTiming || event.button !== 0) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    const edge = (event.target as HTMLElement).dataset.edge;
                    suppressClick.current = false;
                    drag.current = { x: event.clientX, edge: edge === 'start' || edge === 'end' ? edge : 'move' };
                  }}
                  onPointerMove={(event) => moveBlock(event, caption, index)}
                  onPointerCancel={() => {
                    drag.current = null;
                    setDraft(null);
                  }}
                  onPointerUp={() => {
                    drag.current = null;
                    if (!draft) return;
                    const { id, startMs, endMs } = draft;
                    onTiming?.(id, { startMs, endMs });
                    onSelectCaption?.(id);
                    onSeek(startMs);
                    setDraft(null);
                  }}
                  onDoubleClick={() => onReplay?.(caption.id)}
                  onClick={(event) => {
                    if (event.detail && suppressClick.current) return;
                    onSelectCaption?.(caption.id);
                    onSeek(caption.startMs);
                  }}
                >
                  <span data-edge="start" />
                  {caption.text}
                  <span data-edge="end" />
                </button>
              );
            })}

            {(trimming || !captions.length) && (
              <>
                <div
                  role="slider"
                  tabIndex={0}
                  data-track-control
                  className="trim-handle"
                  aria-label={t('preview.trimStartHandle')}
                  aria-valuemin={0}
                  aria-valuemax={Math.max(0, trim.endMs - MIN_TRIM_MS)}
                  aria-valuenow={trim.startMs}
                  aria-valuetext={formatTimecode(trim.startMs, { precision: 'ms' })}
                  style={{ left: `${pct(trim.startMs)}%` }}
                  onPointerDown={handlePointerDown('start')}
                  onKeyDown={handleKeyDown('start')}
                />
                <div
                  role="slider"
                  tabIndex={0}
                  data-track-control
                  className="trim-handle"
                  aria-label={t('preview.trimEndHandle')}
                  aria-valuemin={trim.startMs + MIN_TRIM_MS}
                  aria-valuemax={duration}
                  aria-valuenow={trim.endMs}
                  aria-valuetext={formatTimecode(trim.endMs, { precision: 'ms' })}
                  style={{ left: `${pct(trim.endMs)}%` }}
                  onPointerDown={handlePointerDown('end')}
                  onKeyDown={handleKeyDown('end')}
                />
              </>
            )}
            <div className="trim-playhead" style={{ left: `${pct(currentTimeMs)}%` }} />
          </div>
        </div>
      </div>
      {trimming && (
        <div className="trim-controls">
          <TimecodeInput
            label={t('preview.startTime')}
            valueMs={trim.startMs}
            minMs={0}
            maxMs={Math.max(0, trim.endMs - MIN_TRIM_MS)}
            onCommit={(startMs) => commit({ startMs, endMs: trim.endMs })}
          />
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              commit({ startMs: clamp(currentTimeMs, 0, Math.max(0, trim.endMs - MIN_TRIM_MS)), endMs: trim.endMs })
            }
          >
            {t('preview.setStartAtPlayhead')}
          </button>
          <TimecodeInput
            label={t('preview.endTime')}
            valueMs={trim.endMs}
            minMs={trim.startMs + MIN_TRIM_MS}
            maxMs={duration}
            onCommit={(endMs) => commit({ startMs: trim.startMs, endMs })}
          />
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              commit({ startMs: trim.startMs, endMs: clamp(currentTimeMs, trim.startMs + MIN_TRIM_MS, duration) })
            }
          >
            {t('preview.setEndAtPlayhead')}
          </button>
          <span className="trim-kept-duration">
            {t('preview.keptDuration', { seconds: formatSeconds(keptLengthMs) })}
          </span>
        </div>
      )}
    </div>
  );
}

type TimecodeInputProps = {
  label: string;
  valueMs: number;
  minMs: number;
  maxMs: number;
  onCommit: (ms: number) => void;
};

/**
 * Editable timecode. Enter or blur commits a valid value inside [minMs, maxMs].
 * Anything else (unparseable, out of range, Escape) reverts to the current value.
 */
function TimecodeInput({ label, valueMs, minMs, maxMs, onCommit }: TimecodeInputProps) {
  const { t } = useTranslation();
  const displayed = formatTimecode(valueMs, { precision: 'ms' });
  const [draft, setDraft] = useState(displayed);

  useEffect(() => {
    setDraft(displayed);
  }, [displayed]);

  const commitDraft = () => {
    const ms = parseTimecode(draft);
    if (ms === null || ms < minMs || ms > maxMs) {
      setDraft(displayed);
      return;
    }

    if (ms !== valueMs) onCommit(ms);
    setDraft(formatTimecode(ms, { precision: 'ms' }));
  };

  return (
    <label className="field trim-timecode">
      <span className="field-label">{label}</span>
      <input
        className="input input-mono"
        inputMode="decimal"
        value={draft}
        aria-invalid={parseTimecode(draft) === null}
        title={t('preview.timecodeHint')}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commitDraft}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commitDraft();
          if (event.key === 'Escape') setDraft(displayed);
        }}
      />
    </label>
  );
}
