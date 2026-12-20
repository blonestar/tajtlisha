import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectSource } from '../../../../shared/types/project';

export function useWaveform(source: ProjectSource | null) {
  const [peaks, setPeaks] = useState<Uint8Array | null>(null);
  const path = source?.hasAudio ? source.inputPath : null;
  useEffect(() => {
    setPeaks(null);
    const api = window.tajtlisha;
    if (!path || !api?.project.waveform) return;
    const jobId = crypto.randomUUID();
    let pending = true;
    void api.project
      .waveform({ jobId, inputPath: path })
      .catch(() => new Uint8Array())
      .then((data) => {
        if (pending) setPeaks(data);
        pending = false;
      });
    return () => {
      if (pending) void api.jobs.cancel(jobId).catch(() => undefined);
      pending = false;
    };
  }, [path, source?.mtimeMs]);
  return peaks;
}

export function Waveform({
  peaks,
  start,
  end,
  width
}: {
  peaks: Uint8Array | null;
  start: number;
  end: number;
  width: number;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!peaks?.length || !ref.current) return;
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = Math.min(16384, Math.max(1, Math.round(width)));
    const colors = getComputedStyle(canvas);
    const accent = colors.getPropertyValue('--accent');
    const muted = colors.getPropertyValue('--text-faint');
    const max = peaks.reduce((a, b) => Math.max(a, b), 1);
    const step = peaks.length / canvas.width;
    for (let x = 0; x < canvas.width; x += 3) {
      let peak = 0;
      for (let i = Math.floor(x * step); i < Math.min(peaks.length, (x + 3) * step); i++)
        peak = Math.max(peak, peaks[i]);
      const height = Math.max(2, Math.sqrt(peak / max) * canvas.height);
      ctx.fillStyle = x >= start * canvas.width && x < end * canvas.width ? accent : muted;
      ctx.fillRect(x, (canvas.height - height) / 2, 2, height);
    }
  }, [peaks, start, end, width]);
  return peaks?.length ? (
    <canvas ref={ref} height={120} className="waveform" aria-label={t('studio.wave')} />
  ) : (
    <span className="wave-status muted">{t(peaks ? 'studio.noWave' : 'shell.loading')}</span>
  );
}
