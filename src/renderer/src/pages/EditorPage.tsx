import ArrowUpLeft from 'lucide-react/dist/esm/icons/arrow-up-left.js';
import ArrowUpRight from 'lucide-react/dist/esm/icons/arrow-up-right.js';
import Settings from 'lucide-react/dist/esm/icons/settings.js';
import List from 'lucide-react/dist/esm/icons/list.js';
import Sparkles from 'lucide-react/dist/esm/icons/sparkles.js';
import SlidersHorizontal from 'lucide-react/dist/esm/icons/sliders-horizontal.js';
import Scissors from 'lucide-react/dist/esm/icons/scissors.js';
import GitMerge from 'lucide-react/dist/esm/icons/git-merge.js';
import Crop from 'lucide-react/dist/esm/icons/crop.js';
import Repeat from 'lucide-react/dist/esm/icons/repeat.js';
import ZoomIn from 'lucide-react/dist/esm/icons/zoom-in.js';
import ZoomOut from 'lucide-react/dist/esm/icons/zoom-out.js';
import Magnet from 'lucide-react/dist/esm/icons/magnet.js';
import Maximize from 'lucide-react/dist/esm/icons/maximize.js';
import Search from 'lucide-react/dist/esm/icons/search.js';
import ListFilter from 'lucide-react/dist/esm/icons/list-filter.js';
import { useWaveform } from '../components/preview/Waveform';
import type { ActiveJob } from '../state/useJobRunner';
import { ProcessingPanel } from '../components/workflow/ProcessingPanel';
import type { ReactElement } from 'react';
import { useImperativeHandle, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import CircleAlert from 'lucide-react/dist/esm/icons/circle-alert.js';
import X from 'lucide-react/dist/esm/icons/x.js';
import { WATERMARK_RANGES } from '../../../shared/watermark-geometry';
import type { TajtlishaApi } from '../../../shared/types/ipc';
import { type CaptionRow, type PreviewTrack } from '../../../shared/types/project';
import type { SubtitlePresetId, SubtitleStyle } from '../../../shared/types/style';
import type { AppSettings } from '../../../shared/types/settings';
import {
  activeWordIndex as litWordIndex,
  resolveWordHighlight,
  timeCaptionWords
} from '../../../shared/word-highlight';
import { CaptionShiftBar } from '../components/captions/CaptionShiftBar';
import { CaptionTable, type CaptionEdge, type CaptionPatch } from '../components/captions/CaptionTable';
import { GeneratePanel } from '../components/workflow/GeneratePanel';
import { FRAME_MS } from '../components/preview/playback';
import { StyleDrawer } from '../components/preview/StyleDrawer';
import { TrimBar, type TrimBarCaption } from '../components/preview/TrimBar';
import { VideoPreview, type ExactFrame, type VideoPreviewHandle } from '../components/preview/VideoPreview';
import { SplitHandle } from '../components/shell/SplitHandle';
import { SPLITTER_PX } from '../hooks/editorLayout';
import { useEditorLayout } from '../hooks/useEditorLayout';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { usePlayhead } from '../hooks/usePlayhead';
import type { Workspace } from '../hooks/useWorkspace';
import {
  captionIssuesFor,
  captionLineLimit,
  polishFor,
  staleCaptionIds,
  summaryTranscript,
  UNKNOWN_LANGUAGE
} from '../hooks/workspaceModel';
import { findActiveCaption, isBlockingCaptionIssue, rowsNeedingTranslation } from '../state/selectors';
import { clampShiftAll, MIN_INSERT_ROOM_MS } from '../state/project-reducer';
import type { ProjectStore } from '../state/useProjectStore';

export type EditorPlayback = Pick<VideoPreviewHandle, 'play' | 'pause' | 'seek'> & {
  status: () => { atMs: number; playing: boolean };
};

export type EditorPageProps = {
  playbackRef?: React.Ref<EditorPlayback>;
  store: ProjectStore;
  settings: AppSettings;
  workspace: Workspace;
  /** True while any job runs. Disables the AI actions. */
  busy: boolean;
  /** Whether the chosen export outputs read the translation (SRT or burned-in). */
  exportNeedsTranslation: boolean;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
  onOpenSettings: (section?: 'logo' | 'connectors' | 'transcription' | 'translation') => void;
  aiJob: ActiveJob | null;
};

export function EditorPage({
  playbackRef,
  store,
  settings,
  workspace,
  busy,
  aiJob,
  exportNeedsTranslation,
  onSettingsChange,
  onOpenSettings
}: EditorPageProps): ReactElement {
  const { t } = useTranslation();
  const { state, dispatch, sourceStatus } = store;
  const project = state.project;
  const source = project.source;

  const videoRef = useRef<VideoPreviewHandle>(null);
  const playhead = usePlayhead(project.trim.startMs);
  const [playing, setPlaying] = useState(false);
  useImperativeHandle(playbackRef, () => ({
    play: () => videoRef.current?.play(),
    pause: () => videoRef.current?.pause(),
    seek: (atMs) => videoRef.current?.seek(atMs),
    status: () => ({ atMs: playhead.timeRef.current, playing })
  }), [playhead.timeRef, playing]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exact, setExact] = useState<ExactFrame | null>(null);
  const [exactBusy, setExactBusy] = useState(false);
  const exactRequestRef = useRef(0);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const hasRows = project.captions.length > 0;
  const [panel, setPanel] = useState<'captions' | 'ai' | 'style'>(hasRows ? 'captions' : 'ai');
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [snap, setSnap] = useState(false);
  const [trimOpen, setTrimOpen] = useState(false);
  const [loopId, setLoopId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const [shift, setShift] = useState(false);
  const preview = useRef<HTMLElement>(null);
  const changeZoom = (step: number) => setZoom((value) => Math.max(1, Math.min(32, value * 2 ** step)));
  useEffect(() => {
    setPanel(hasRows ? 'captions' : 'ai');
    setLoopId(null);
    setSelectedId(null);
    setQuery('');
    setEditingId(null);
    setReview(false);
  }, [hasRows, project.transcription]);
  useEffect(() => {
    if (workspace.jobResult?.kind === 'translate' && workspace.jobResult.status === 'done') setPanel('captions');
  }, [workspace.jobResult]);
  const layout = useEditorLayout();

  const inputPath = source?.inputPath ?? null;
  // A missing file has no playable URL. The banner above the page asks for it.
  const visibleSource = sourceStatus === 'missing' ? null : source;
  const peaks = useWaveform(visibleSource);
  const captionLimit = captionLineLimit(project, settings);
  // Empty translations are expected while they are being generated.
  const requireTranslation = aiJob?.kind !== 'translate' && (project.previewTrack === 'translation' || exportNeedsTranslation);

  const issues = useMemo(
    () => captionIssuesFor(project, settings, requireTranslation),
    [project, settings, requireTranslation]
  );
  const staleIds = useMemo(() => staleCaptionIds(issues), [issues]);
  const activeCaption = findActiveCaption(project.captions, playhead.timeMs) ?? null;
  const focused = playing ? activeCaption : (project.captions.find((row) => row.id === selectedId) ?? activeCaption);
  const loop = project.captions.find((row) => row.id === loopId);
  // Keep the row mounted until the user leaves it, even after the first keystroke resolves an issue.
  const matches = useMemo(
    () =>
      project.captions.filter(
        (row) =>
          row.id === editingId ||
          ((!review || issues[row.id]?.length || !row.translation.trim()) &&
            (!query || (row.original + ' ' + row.translation).toLowerCase().includes(query.toLowerCase())))
      ),
    [project.captions, review, query, issues, editingId]
  );
  // A merge always targets the next row in the project, even when the list is filtered.
  const mergeableIds = useMemo(() => {
    const visible = new Set(matches);
    const ids = new Set<string>();
    project.captions.forEach((row, index) => {
      if (visible.has(row) && visible.has(project.captions[index + 1])) ids.add(row.id);
    });
    return ids;
  }, [project.captions, matches]);
  function replay(id: string) {
    const row = project.captions.find((item) => item.id === id);
    if (!row) return;
    setLoopId(null);
    closeExactFrame();
    setSelectedId(id);
    videoRef.current?.replay(row);
  }
  function selectCaption(id: string) {
    setSelectedId(id);
    if (id !== loopId) setLoopId(null);
  }
  const captionText = activeCaption
    ? project.previewTrack === 'translation'
      ? activeCaption.translation
      : activeCaption.original
    : null;
  const wordHighlightMode = resolveWordHighlight(project.style).mode;
  // Word spans depend on the caption and style, not on the playhead, so they are memoized per caption.
  const wordSpans = useMemo(() => {
    if (wordHighlightMode === 'off' || !activeCaption || captionText === null) return [];
    // Only the original text has word timing; the translation is spread by characters.
    const words = project.previewTrack === 'original' ? activeCaption.words : undefined;
    return timeCaptionWords(captionText, activeCaption.startMs, activeCaption.endMs, words).spans;
  }, [wordHighlightMode, activeCaption, captionText, project.previewTrack]);
  const activeWordIndex = litWordIndex(wordSpans, playhead.timeMs);

  // An exact frame belongs to one file and one logo setup (the logo is burned
  // into it). Drop it, and any render in flight, when either changes.
  const watermarkKey = JSON.stringify(settings.watermark);
  useEffect(() => {
    exactRequestRef.current += 1;
    setExact(null);
    setExactBusy(false);
  }, [inputPath, watermarkKey]);

  const { transcriptionProvider, textProvider, summaryProvider } = workspace;
  const pendingTranslations = useMemo(() => {
    const pending = new Set(rowsNeedingTranslation(project));
    return project.captions.filter((row) => pending.has(row.id) && row.original.trim()).length;
  }, [project]);

  // Playback and frame keys. Space pauses or plays; arrows step frames; J/K/L are the common editor keys; M mutes.
  const seekBy = useCallback(
    (deltaMs: number) => {
      const handle = videoRef.current;
      if (!handle) return;
      handle.pause();
      closeExactFrame();
      handle.seek(playhead.timeRef.current + deltaMs);
    },
    [playhead.timeRef]
  );

  useKeyboardShortcuts([
    { key: ' ', handler: () => videoRef.current?.toggle() },
    { key: 'k', handler: () => videoRef.current?.pause() },
    { key: 'ArrowLeft', handler: () => seekBy(-FRAME_MS) },
    { key: 'ArrowRight', handler: () => seekBy(FRAME_MS) },
    { key: 'ArrowLeft', shift: true, handler: () => seekBy(-1000) },
    { key: 'ArrowRight', shift: true, handler: () => seekBy(1000) },
    { key: 'j', handler: () => seekBy(-1000) },
    { key: 'l', handler: () => seekBy(1000) },
    { key: 'm', handler: () => videoRef.current?.toggleMute() }
  ]);

  function seekTo(ms: number): void {
    if (loop && (ms < loop.startMs || ms >= loop.endMs)) setLoopId(null);
    closeExactFrame();
    videoRef.current?.seek(ms);
  }

  function updateCaption(id: string, patch: CaptionPatch): void {
    dispatch({ type: 'caption/update', id, patch });
  }

  function insertAfter(id: string): void {
    const index = project.captions.findIndex((caption) => caption.id === id);
    const caption = project.captions[index];
    if (!caption) return;
    const next = project.captions[index + 1];
    const room = (next ? next.startMs : project.trim.endMs) - caption.endMs;
    if (room < MIN_INSERT_ROOM_MS) {
      setLocalNotice(t('shell.captions.noRoom'));
      return;
    }
    dispatch({ type: 'caption/insert', atMs: caption.endMs });
  }

  function splitCaption(id: string): void {
    const caption: CaptionRow | undefined = project.captions.find((item) => item.id === id);
    if (!caption) return;
    // Split at the playhead when it is inside the caption, otherwise at the middle.
    const playheadMs = playhead.timeRef.current;
    const inside = playheadMs > caption.startMs && playheadMs < caption.endMs;
    const atMs = inside ? playheadMs : Math.round((caption.startMs + caption.endMs) / 2);
    dispatch({ type: 'caption/split', id, atMs });
  }

  function shiftAllCaptions(deltaMs: number): void {
    const applied = clampShiftAll(project.captions, deltaMs);
    if (applied === 0) {
      setLocalNotice(t('shell.captions.shiftAtStart'));
      return;
    }
    dispatch({ type: 'captions/shiftAll', deltaMs });
    if (applied !== deltaMs) {
      setLocalNotice(t('shell.captions.shiftLimited', { seconds: String(-applied / 1000) }));
    }
  }

  function deleteCaption(id: string): void {
    dispatch({ type: 'caption/delete', id });
    setSelectedId((current) => (current === id ? null : current));
  }

  async function requestExactFrame(): Promise<void> {
    const api = typeof window === 'undefined' ? undefined : (window.tajtlisha as TajtlishaApi | undefined);
    if (!api || !source) return;

    const requestId = exactRequestRef.current + 1;
    exactRequestRef.current = requestId;
    setExactBusy(true);
    try {
      const atMs = playhead.timeRef.current;
      const { dataUrl } = await api.project.renderPreviewFrame({
        inputPath: source.inputPath,
        atMs,
        videoWidth: source.width,
        videoHeight: source.height,
        text: captionText ?? '',
        style: project.style,
        activeWordIndex: litWordIndex(wordSpans, atMs),
        watermark: settings.watermark
      });
      if (requestId === exactRequestRef.current) setExact({ dataUrl, atMs });
    } catch {
      if (requestId === exactRequestRef.current) setLocalNotice(t('shell.captions.exactFrameFailed'));
    } finally {
      if (requestId === exactRequestRef.current) setExactBusy(false);
    }
  }

  function closeExactFrame(): void {
    exactRequestRef.current += 1;
    setExact(null);
    setExactBusy(false);
  }

  const trimCaptions: TrimBarCaption[] = project.captions.map((caption) => ({
    id: caption.id,
    text: caption[project.previewTrack] || caption.original,
    startMs: caption.startMs,
    endMs: caption.endMs,
    hasIssue: (issues[caption.id] ?? []).some((issue) => isBlockingCaptionIssue(issue.code))
  }));

  // A detected language outside PROJECT_LANGUAGES is kept; the panel shows it as an extra option.
  const languageValue = (code: string | undefined): string => (!code || code === UNKNOWN_LANGUAGE ? 'auto' : code);

  const { timeline } = layout;
  const logo = settings.watermark;
  const logoCorners = [
    ['top_left', ArrowUpLeft, t('settings.logo.positionTopLeft')],
    ['top_right', ArrowUpRight, t('settings.logo.positionTopRight')]
  ] as const;
  const tabs = [
    ['captions', List],
    ['ai', Sparkles],
    ['style', SlidersHorizontal]
  ] as const;
  return (
    <div
      className="editor-workspace"
      ref={layout.workspaceRef}
      style={{
        gridTemplateColumns: layout.measured ? `minmax(0, 1fr) ${SPLITTER_PX}px ${layout.captions.value}px` : undefined,
        gridTemplateRows: `minmax(245px, 1fr) ${SPLITTER_PX}px ${trimOpen ? Math.max(222, timeline.value) : timeline.value}px`
      }}
    >
      <section className="editor-column editor-video" ref={preview} aria-label={t('shell.areas.preview')}>
        <div className="editor-preview-head">
          {hasRows ? (
            <div className="segmented" role="group" aria-label={t('shell.track.label')}>
              {(['original', 'translation'] as const satisfies readonly PreviewTrack[]).map((track) => (
                <button
                  key={track}
                  type="button"
                  aria-pressed={project.previewTrack === track}
                  onClick={() => dispatch({ type: 'previewTrack/set', track })}
                >
                  {track === 'original' ? t('shell.track.original') : t('shell.track.translation')}
                </button>
              ))}
            </div>
          ) : (
            <strong>{t('studio.preview')}</strong>
          )}
          <div className="segmented preview-logo" role="group" aria-label={t('settings.nav.logo')}>
            <label title={t('settings.logo.enabledHint')}>
              <input
                type="checkbox"
                aria-label={t('settings.logo.show')}
                checked={logo.enabled}
                onChange={(event) => onSettingsChange({ watermark: { ...logo, enabled: event.target.checked } })}
              />
              {t('settings.nav.logo')}
            </label>
            {logo.enabled && (
              <>
                {logoCorners.map(([position, Icon, label]) => (
                  <button
                    key={position}
                    type="button"
                    aria-label={label}
                    title={label}
                    aria-pressed={logo.position === position}
                    onClick={() => onSettingsChange({ watermark: { ...logo, position } })}
                  >
                    <Icon size={16} />
                  </button>
                ))}
                <label title={t('settings.logo.size')}>
                  <input
                    type="range"
                    aria-label={t('settings.logo.size')}
                    {...WATERMARK_RANGES.sizePercent}
                    value={logo.sizePercent}
                    onChange={(event) => onSettingsChange({ watermark: { ...logo, sizePercent: event.target.valueAsNumber } })}
                  />
                  <span>{t('settings.logo.percentValue', { value: logo.sizePercent })}</span>
                </label>
                <button
                  type="button"
                  aria-label={t('settings.logo.configure')}
                  title={t('settings.logo.configure')}
                  onClick={async () => {
                    if (document.fullscreenElement) await document.exitFullscreen();
                    onOpenSettings('logo');
                  }}
                >
                  <Settings size={15} />
                </button>
              </>
            )}
          </div>
          {source && (
            <span className="preview-resolution muted">
              {source.width} &times; {source.height}
            </span>
          )}
          <button
            className="btn btn-icon btn-ghost"
            aria-label={t('studio.fullscreen')}
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else void preview.current?.requestFullscreen();
            }}
          >
            <Maximize size={17} />
          </button>
        </div>

        <div className="editor-preview">
          <VideoPreview
            ref={videoRef}
            source={visibleSource}
            trim={project.trim}
            captionText={captionText}
            style={project.style}
            activeWordIndex={activeWordIndex}
            watermark={settings.watermark}
            onTimeUpdate={(ms) => {
              playhead.report(ms);
              if (selectedId && focused && (ms < focused.startMs || ms >= focused.endMs)) setSelectedId(null);
            }}
            onPlayingChange={(value) => {
              setPlaying(value);
              if (value) setSelectedId(null);
            }}
            transportHost={host}
            loopRange={loop}
            loopButton={
              <button
                className="btn btn-icon btn-ghost"
                aria-label={t('studio.loop')}
                title={t('studio.loop')}
                disabled={!focused && !loop}
                aria-pressed={!!loop}
                onClick={() => {
                  if (loop) setLoopId(null);
                  else if (focused) {
                    setLoopId(focused.id);
                    seekTo(focused.startMs);
                    videoRef.current?.play();
                  }
                }}
              >
                <Repeat size={16} />
              </button>
            }
            onPlaybackError={workspace.reportPlaybackError}
            exactFrame={exact}
            onRequestExactFrame={() => void requestExactFrame()}
            onCloseExactFrame={closeExactFrame}
            exactFrameBusy={exactBusy}
            emptyState={visibleSource ? undefined : <p className="muted">{t('shell.source.missingPreview')}</p>}
          />
        </div>
      </section>
      <SplitHandle
        orientation="vertical"
        reverse
        label={t('shell.layout.resizeColumns')}
        value={layout.captions.value}
        min={layout.captions.min}
        max={layout.captions.max}
        onValueChange={layout.captions.set}
        onValueCommit={layout.captions.commit}
        onReset={layout.captions.reset}
      />

      <section className="editor-column editor-column-main" aria-label={t('shell.areas.captions')}>
        <div className="studio-tabs">
          {tabs.map(([name, Icon]) => (
            <button
              key={name}
              aria-pressed={(aiJob ? 'ai' : panel) === name}
              disabled={name !== 'ai' && (!hasRows || !!aiJob)}
              onClick={() => setPanel(name)}
            >
              <Icon size={17} />
              {t('studio.' + name)}
            </button>
          ))}
        </div>
        {localNotice && (
          <div className="message message-warning editor-notice" role="status">
            <CircleAlert aria-hidden="true" size={14} />
            <span>{localNotice}</span>
            <button
              type="button"
              className="btn btn-icon btn-sm btn-ghost"
              aria-label={t('shell.dismiss')}
              title={t('shell.dismiss')}
              onClick={() => setLocalNotice(null)}
            >
              <X aria-hidden="true" size={12} />
            </button>
          </div>
        )}

        {aiJob ? (
          <ProcessingPanel
            job={aiJob}
            combined={workspace.combined}
            sourceLanguage={languageValue(project.sourceLanguage)}
            targetLanguage={project.targetLanguage}
            captionCount={project.captions.length}
            polish={polishFor(settings) !== 'none'}
            onCancel={workspace.cancelJob}
          />
        ) : panel === 'ai' ? (
          <GeneratePanel
            hasSource={visibleSource !== null}
            hasAudio={source?.hasAudio ?? false}
            transcriptionProvider={transcriptionProvider}
            textProvider={textProvider}
            summaryProvider={summaryProvider}
            sourceLanguage={languageValue(project.sourceLanguage)}
            targetLanguage={project.targetLanguage}
            captionCount={project.captions.length}
            rowsNeedingTranslation={pendingTranslations}
            timingSource={project.transcription?.timingSource}
            busy={busy}
            onSourceLanguageChange={(code) =>
              dispatch({ type: 'languages/set', sourceLanguage: code === 'auto' ? UNKNOWN_LANGUAGE : code })
            }
            onTargetLanguageChange={(code) => dispatch({ type: 'languages/set', targetLanguage: code })}
            connector={settings.aiConnector}
            onTranscribe={() => workspace.requestTranscribe()}
            onGenerate={() => workspace.requestTranscribe(true)}
            onAdd={() => {
              const atMs = Math.max(
                project.trim.startMs,
                Math.min(Math.round(playhead.timeRef.current), project.trim.endMs - MIN_INSERT_ROOM_MS)
              );
              dispatch({ type: 'caption/insert', atMs });
              seekTo(atMs);
            }}
            onTranslate={workspace.requestTranslate}
            summaryEnabled={settings.summary.enabled}
            summarizableRows={summaryTranscript(project).length}
            hasSummary={workspace.summary !== null}
            videoContext={project.videoContext ?? ''}
            onVideoContextChange={(videoContext) => dispatch({ type: 'project/setVideoContext', videoContext })}
            onSummarize={workspace.summarize}
            onShowSummary={workspace.openSummary}
            onOpenSettings={onOpenSettings}
          />
        ) : panel === 'style' ? (
          <StyleDrawer
            open
            style={project.style}
            onChange={(patch: Partial<SubtitleStyle>) => dispatch({ type: 'style/set', patch })}
            onApplyPreset={(presetId: SubtitlePresetId) => dispatch({ type: 'style/applyPreset', presetId })}
          />
        ) : (
          <div
            className="editor-captions"
            onFocus={(event) => setEditingId(event.target.closest<HTMLElement>('[data-row-id]')?.dataset.rowId ?? null)}
            onBlur={() => setEditingId(null)}
          >
            <div className="studio-tools">
              <span>{t('captions.count', { count: project.captions.length })}</span>
              <button className="btn btn-sm btn-ghost" aria-pressed={review} onClick={() => setReview(!review)}>
                <ListFilter size={15} />
                {t('studio.review')}
              </button>
              <label>
                <Search size={15} />
                <input
                  type="search"
                  value={query}
                  placeholder={t('studio.search')}
                  aria-label={t('studio.search')}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <button
                className="btn btn-icon btn-ghost"
                aria-label={t('captions.shift.label')}
                title={t('captions.shift.label')}
                aria-pressed={shift}
                onClick={() => setShift(!shift)}
              >
                <SlidersHorizontal size={15} />
              </button>
            </div>
            {shift && <CaptionShiftBar onShift={shiftAllCaptions} />}
            <CaptionTable
              captions={matches}
              mergeableIds={mergeableIds}
              onReplay={replay}
              emptyState={t('studio.noMatches')}
              issues={issues}
              staleIds={staleIds}
              activeCaptionId={activeCaption?.id ?? null}
              selectedCaptionId={selectedId}
              maxCharsPerLine={captionLimit}
              trimStartMs={project.trim.startMs}
              showTranslation
              originalLabel={t('shell.track.original')}
              translationLabel={t('shell.track.translation')}
              onSelect={selectCaption}
              onSeek={seekTo}
              onUpdate={updateCaption}
              onInsertAfter={insertAfter}
              onSplit={splitCaption}
              onMerge={(id) => dispatch({ type: 'caption/mergeWithNext', id })}
              onDelete={deleteCaption}
              onNudge={(id: string, deltaMs: number, edge: CaptionEdge) =>
                dispatch({ type: 'caption/nudge', id, deltaMs, edge })
              }
            />
          </div>
        )}
      </section>
      <SplitHandle
        orientation="horizontal"
        reverse
        label={t('studio.resize')}
        value={timeline.value}
        min={timeline.min}
        max={timeline.max}
        onValueChange={timeline.set}
        onValueCommit={timeline.commit}
        onReset={timeline.reset}
      />
      <div className="editor-trim">
        <div className="studio-controls">
          <div className="studio-edit">
            <button className="btn btn-ghost" disabled={!focused} onClick={() => focused && splitCaption(focused.id)}>
              <Scissors size={16} />
              {t('studio.split')}
            </button>
            <button
              className="btn btn-ghost"
              disabled={!focused || !mergeableIds.has(focused.id)}
              onClick={() => focused && dispatch({ type: 'caption/mergeWithNext', id: focused.id })}
            >
              <GitMerge size={16} />
              {t('studio.merge')}
            </button>
            <button className="btn btn-ghost" aria-pressed={trimOpen} onClick={() => setTrimOpen(!trimOpen)}>
              <Crop size={16} />
              {t('studio.trim')}
            </button>
          </div>
          <div className="studio-player" ref={setHost} />
          <div className="studio-zoom">
            <button
              className="btn btn-icon btn-ghost"
              title={t('studio.snap')}
              aria-label={t('studio.snap')}
              aria-pressed={snap}
              disabled={!peaks?.length}
              onClick={() => setSnap(!snap)}
            >
              <Magnet size={17} />
            </button>
            <button
              className="btn btn-icon btn-ghost"
              aria-label={t('studio.out')}
              disabled={zoom === 1}
              onClick={() => changeZoom(-1)}
            >
              <ZoomOut size={17} />
            </button>
            <button
              className="btn btn-icon btn-ghost"
              aria-label={t('studio.in')}
              disabled={zoom === 32}
              onClick={() => changeZoom(1)}
            >
              <ZoomIn size={17} />
            </button>
          </div>
        </div>
        {source && (
          <TrimBar
            durationMs={source.durationMs}
            trim={project.trim}
            currentTimeMs={playhead.timeMs}
            captions={trimCaptions}
            selectedCaptionId={focused?.id}
            peaks={visibleSource?.hasAudio ? peaks : undefined}
            zoom={zoom}
            onZoom={changeZoom}
            trimming={trimOpen}
            snapping={snap}
            onReplay={replay}
            onTiming={updateCaption}
            onTrimChange={(range) => dispatch({ type: 'trim/set', startMs: range.startMs, endMs: range.endMs })}
            onSeek={seekTo}
            onSelectCaption={(id) => {
              selectCaption(id);
              setPanel('captions');
              setReview(false);
              setQuery('');
            }}
          />
        )}
      </div>
    </div>
  );
}
