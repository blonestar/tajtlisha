import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { EditorRequest } from '../../../shared/types/ipc';
import type { ProjectDocument } from '../../../shared/types/project';
import { activeWordIndex, timeCaptionWords } from '../../../shared/word-highlight';
import type { EditorPlayback } from '../pages/EditorPage';
import type { ProjectStore } from '../state/useProjectStore';
import type { JobRunner, JobRunResult } from '../state/useJobRunner';
import { blockingIssueCount, findActiveCaption, rowsNeedingTranslation, workflowStep } from '../state/selectors';
import { providerRolesOf } from '../utils/providerRoles';
import type { AppRuntime } from './useAppRuntime';
import type { Workspace } from './useWorkspace';
import type { ExportDialogModel } from './useExportDialog';
import { editedProject } from './editorEdits';
import {
  captionIssuesFor, captionLineLimit, captionsForExport, fileNameOf, folderOf, outputsNeedTranslation, sanitizeBaseName
} from './workspaceModel';

type Editor = {
  store: ProjectStore;
  runtime: AppRuntime;
  workspace: Workspace;
  job: JobRunner;
  exportModel: ExportDialogModel;
  playback: RefObject<EditorPlayback | null>;
  settingsOpen: boolean;
};

function version(project: ProjectDocument) {
  return project.id + ':' + project.revision;
}

type Operation = { task: string; version: string; outcome: JobRunResult<unknown> | null };

export function useEditorCommands(editor: Editor) {
  const [connected, setConnected] = useState(false);
  const [operation, setOperation] = useState<Operation | null>(null);
  const current = useRef(editor);
  const writing = useRef(false);

  async function handle({ command, source: opened }: EditorRequest) {
    const { store, runtime, workspace, job, exportModel, playback, settingsOpen } = current.current;
    const { project, past, future } = store.state;
    const { source, captions, ...metadata } = project;
    const { settings, providers } = runtime;
    const token = version(project);
    const roles = providerRolesOf(settings, providers);
    const api = window.tajtlisha;

    if (command.name === 'get_state') {
      const trimmed = { ...project, captions: captionsForExport(project) };
      return {
        ...metadata, version: token, source: source && { ...source, fileUrl: undefined },
        sourceStatus: store.sourceStatus ?? (source ? 'ok' : null), dirty: store.isDirty, saveError: store.saveError, loadError: store.loadError,
        canUndo: !!past.length, canRedo: !!future.length, step: workflowStep(project),
        captionCount: captions.length, inTrim: trimmed.captions.length, pendingTranslations: rowsNeedingTranslation(trimmed).length,
        blockingIssues: blockingIssueCount(captionIssuesFor(trimmed, settings, true)),
        maxCharsPerLine: captionLineLimit(project, settings), maxLinesPerCaption: settings.aiConnector.maxLinesPerCaption,
        job: job.job, operation, playback: playback.current?.status(), confirmationPending: !!workspace.confirm,
        settingsOpen, exportOpen: exportModel.open, summary: workspace.summary, summaryOpen: workspace.summaryOpen
      };
    }
    if (command.name === 'get_captions') {
      const { offset = 0, limit = 50, includeWords } = command.args;
      const issues = captionIssuesFor(project, settings, true);
      return { version: token, total: captions.length, offset, captions: captions.slice(offset, offset + limit).map(row => ({
        ...row, words: includeWords ? row.words : undefined, issues: issues[row.id],
        translationCharsPerSecond: Math.round(Array.from(row.translation).length * 1000 / Math.max(1, row.endMs - row.startMs))
      })) };
    }
    if (command.name === 'get_settings') {
      return {
        version: token, app: await api.app.getInfo(), ffmpeg: await api.media.getFfmpegStatus(), roles,
        providers: runtime.allProviders.map(({ id, displayName, enabled, connected, capabilities }) =>
          ({ id, displayName, enabled, connected, capabilities })),
        settings
      };
    }
    if (command.name === 'list_models') {
      const { provider, capability } = command.args;
      if (!providers.some(p => p.id === provider && p.capabilities[capability])) throw new Error('Capability unavailable');
      return runtime.listModels(provider, capability);
    }
    if (command.name === 'cancel_job') {
      if (job.job?.id !== command.args.jobId) throw new Error('Job is no longer active');
      await job.cancel();
      return { cancelRequested: true };
    }
    if (command.args.version !== token) throw new Error('Project changed. Refresh get_state before editing.');
    if (command.name === 'save_project') {
      const result = await store.flush();
      if (!result.ok) throw new Error(result.error);
      return { saved: token };
    }

    if (command.name === 'preview_frame' || command.name === 'playback') {
      const { atMs } = command.args;
      if (!source || !playback.current || !source.fileUrl) throw new Error('No playable video');
      if (atMs !== undefined && (atMs < project.trim.startMs || atMs >= project.trim.endMs)) throw new Error('Outside trim');
      if (command.name === 'playback') {
        if (command.args.playing === false) playback.current.pause();
        if (atMs !== undefined) playback.current.seek(atMs);
        if (command.args.playing) playback.current.play();
        return playback.current.status();
      }
      const time = command.args.atMs;
      const row = findActiveCaption(captions, time);
      const text = row?.[project.previewTrack] ?? '';
      const words = project.previewTrack === 'original' ? row?.words : undefined;
      const spans = row ? timeCaptionWords(text, row.startMs, row.endMs, words).spans : [];
      const frame = await api.project.renderPreviewFrame({
        inputPath: source.inputPath, videoWidth: source.width, videoHeight: source.height, atMs: time,
        text, style: project.style, activeWordIndex: activeWordIndex(spans, time),
        watermark: { ...settings.watermark, enabled: command.args.includeLogo ?? settings.watermark.enabled }
      });
      return frame.dataUrl;
    }

    if (writing.current || job.job || operation?.outcome === null) throw new Error('Editor busy. Poll get_state.');
    if (workspace.confirm || settingsOpen || exportModel.open || workspace.summaryOpen) throw new Error('Resolve the open editor dialog first');
    writing.current = true;
    try {
      if (command.name === 'update_settings') {
        const { aiConnector, watermark, summary, exportDefaults } = command.args;
        for (const [id, task] of [[aiConnector?.activeProviderId, 'transcription'], [aiConnector?.textProviderId, 'translation'],
          [summary?.providerId, 'summary']] as const) {
          if (id && !providers.some(p => p.id === id && p.capabilities[task])) throw new Error('Provider unavailable for ' + task);
        }
        await runtime.updateSettings({
          ...(aiConnector && { aiConnector: { ...settings.aiConnector, ...aiConnector,
            transcriptionModelByProvider: { ...settings.aiConnector.transcriptionModelByProvider, ...aiConnector.transcriptionModelByProvider },
            textModelByProvider: { ...settings.aiConnector.textModelByProvider, ...aiConnector.textModelByProvider } } }),
          ...(watermark && { watermark: { ...settings.watermark, ...watermark } }),
          ...(summary && { summary: { ...settings.summary, ...summary, modelByProvider: { ...settings.summary.modelByProvider, ...summary.modelByProvider } } }),
          ...(exportDefaults && { exportDefaults: { ...settings.exportDefaults, ...exportDefaults } })
        });
        return { updated: true };
      }

      if (command.name === 'open_video') {
        if (!opened || (command.args.relink && !source)) throw new Error('Invalid video or relink');
        const saved = await store.flush();
        if (!saved.ok) throw new Error(saved.error);
        if (version(current.current.store.state.project) !== token || current.current.job.job) throw new Error('Editor changed during import');
        flushSync(() => {
          store.dispatch(command.args.relink ? { type: 'source/relink', source: opened }
            : { type: 'source/set', source: opened, newProjectId: crypto.randomUUID() });
          if (command.args.targetLanguage) store.dispatch({ type: 'languages/set', targetLanguage: command.args.targetLanguage });
          setOperation(null);
        });
      } else {
        if (!source) throw new Error('Open a video first');
        if (command.name === 'edit_project' || command.name === 'replace_captions') {
          const next = editedProject(project, command);
          flushSync(() => store.dispatch({ type: 'project/commit', project: next }));
        } else if (command.name === 'history') {
          if (!(command.args.action === 'undo' ? past : future).length) throw new Error('No history for this action');
          flushSync(() => store.dispatch({ type: command.args.action === 'undo' ? 'history/undo' : 'history/redo' }));
        } else {
          if (!source.fileUrl || store.sourceStatus === 'changed') throw new Error('Relink the source first');
          const task = command.name === 'run_ai' ? command.args.task : 'export';
          let work: Promise<JobRunResult<unknown> | undefined>;
          if (command.name === 'run_ai') {
            const { task, replaceExisting = false } = command.args;
            const provider = task === 'transcribe' ? workspace.transcriptionProvider :
              task === 'translate' ? workspace.textProvider : workspace.summaryProvider;
            if (!provider?.connected || !(task === 'transcribe' ? provider.canTranscribe :
              task === 'translate' ? provider.canTranslate : provider.canSummarize)) throw new Error('No connected provider for ' + task);
            if (task === 'transcribe' && !source.hasAudio) throw new Error('Video has no audio');
            if (task === 'transcribe' && captions.length && !replaceExisting) throw new Error('Transcription would replace captions');
            if (task !== 'transcribe' && !captions.some(row => row.original.trim())) throw new Error('No transcript');
            if (task === 'translate' && !replaceExisting && !rowsNeedingTranslation(project).length) {
              throw new Error('All captions are already translated');
            }
            work = workspace.runAi(task, replaceExisting);
          } else {
            const { originalSrt, translationSrt, video, outputFolder, baseName, includeLogo } = command.args;
            const outputs = { originalSrt, translationSrt, video };
            const trimmed = { ...project, captions: captionsForExport(project) };
            if (!originalSrt && !translationSrt && video === 'none') throw new Error('Select an output');
            if (!trimmed.captions.length || blockingIssueCount(captionIssuesFor(trimmed, settings, outputsNeedTranslation(outputs))) ||
              (outputsNeedTranslation(outputs) && rowsNeedingTranslation(trimmed).length)) {
              throw new Error('Review timing and missing or stale captions before export');
            }
            work = exportModel.runExport({
              outputs, includeLogo: includeLogo ?? settings.watermark.enabled,
              outputFolder: outputFolder ?? settings.defaultOutputFolder ?? folderOf(source.inputPath),
              baseName: baseName ?? sanitizeBaseName(fileNameOf(source.inputPath))
            });
          }
          const started = { task, version: token, outcome: null };
          flushSync(() => setOperation(started));
          void work.then(outcome => setOperation({ ...started, outcome: outcome ?? { status: 'error', code: 'UNKNOWN', detail: 'No eligible captions' } }),
            () => setOperation({ ...started, outcome: { status: 'error', code: 'UNKNOWN' } }));
          return { task, started: true, version: token };
        }
      }
      return { version: version(current.current.store.state.project) };
    } finally {
      writing.current = false;
    }
  }

  const handler = useRef(handle);
  useLayoutEffect(() => {
    current.current = editor;
    handler.current = handle;
  });
  useEffect(() => {
    if (editor.store.ready) return window.tajtlisha?.editor?.onRequest(request => handler.current(request), setConnected);
  }, [editor.store.ready]);
  return { connected, agentJob: operation?.outcome === null ? editor.job.job : null };
}
