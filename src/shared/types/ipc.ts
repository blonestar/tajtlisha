import type {
  AiProviderCapabilities,
  AiProviderId,
  ConnectProviderInput,
  ProviderModelDescriptor,
  ProviderStatus,
  ProviderSummary,
  TestConnectionResult
} from './ai';
import type { SelectOutputFolderResult } from './export';
import type {
  JobProgressEvent,
  ProjectExportRequest,
  ProjectExportResult,
  SummarizeTranscriptRequest,
  SummarizeTranscriptResult,
  TranscribeClipRequest,
  TranscribeClipResult,
  TranslateCaptionsRequest,
  TranslateCaptionsResult
} from './jobs';
import type { FfmpegStatus } from './media';
import type { ProjectDocument, ProjectLoadResult, ProjectSource } from './project';
import type { SubtitleStyle } from './style';
import type { AppSettings } from './settings';
import type { WatermarkSettings } from './watermark';
import type { UpdateState } from './updates';

/**
 * IPC channel names. Main registers handlers for exactly these, preload
 * forwards exactly these. Keep in sync with TajtlishaApi below.
 */
export const IPC_CHANNELS = {
  editorRequest: 'editor:request',
  editorDiagnostics: 'editor:diagnostics',
  editorReady: 'editor:ready',
  editorConnected: 'editor:connected',
  editorReply: 'editor:reply',
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  settingsReset: 'settings:reset',

  aiListProviders: 'ai:listProviders',
  aiGetProviderStatus: 'ai:getProviderStatus',
  aiConnectProvider: 'ai:connectProvider',
  aiDisconnectProvider: 'ai:disconnectProvider',
  aiTestConnection: 'ai:testConnection',
  aiListModels: 'ai:listModels',

  projectSelectVideo: 'project:selectVideo',
  projectOpenDroppedVideo: 'project:openDroppedVideo',
  projectLoadLast: 'project:loadLast',
  projectSave: 'project:save',
  projectCreatePreviewProxy: 'project:createPreviewProxy',
  projectWaveform: 'project:waveform',
  projectRenderPreviewFrame: 'project:renderPreviewFrame',

  workflowTranscribe: 'workflow:transcribe',
  workflowTranslate: 'workflow:translate',
  workflowSummarize: 'workflow:summarize',

  jobsCancel: 'jobs:cancel',
  /** main -> renderer event, payload JobProgressEvent */
  jobsProgress: 'jobs:progress',

  exportSelectOutputFolder: 'export:selectOutputFolder',
  exportProject: 'export:project',
  exportShowInFolder: 'export:showInFolder',

  mediaGetFfmpegStatus: 'media:getFfmpegStatus',

  updatesGetState: 'updates:getState',
  updatesCheck: 'updates:check',
  updatesDownload: 'updates:download',
  updatesInstall: 'updates:install',
  /** main -> renderer event, payload UpdateState */
  updatesState: 'updates:state',

  appGetInfo: 'app:getInfo',
  /** renderer -> main invoke: opens REPOSITORY_URL in the system browser. */
  appOpenRepository: 'app:openRepository',
  /** main -> renderer event: the app is about to quit; flush pending work. */
  appPrepareQuit: 'app:prepareQuit',
  /**
   * renderer -> main invoke: (requestId, QuitReadyResult). Sent after the
   * renderer tried to flush pending work for that quit request.
   */
  appQuitReady: 'app:quitReady'
} as const;

export type QuitReadyResult = {
  /** False when at least one quit listener failed (e.g. the autosave could not be written). */
  saved: boolean;
  /** Short technical detail of the first failure, for the dialog. */
  detail?: string;
};

export type EditorRequest = {
  id: string;
  command: import('./mcp').ToolRequest;
  source?: ProjectSource;
};

export type EditorReply = { result: unknown } | { error: string };

export type McpDiagnostics = {
  connections: number;
  lastConnected: number | null;
  calls: {
    name: EditorRequest['command']['name'];
    task?: Extract<EditorRequest['command'], { name: 'run_ai' }>['args']['task'];
    at: number;
    status: 'pending' | 'accepted' | 'failed';
  }[];
};

export type TajtlishaApi = {
  editor: {
    diagnostics(): Promise<McpDiagnostics>;
    onDiagnostics(handler: (data: McpDiagnostics) => void): () => void;
    onRequest(handler: (request: EditorRequest) => Promise<unknown>, onConnected: (connected: boolean) => void): () => void;
  };
  settings: {
    get(): Promise<AppSettings>;
    update(patch: Partial<AppSettings>): Promise<AppSettings>;
    reset(): Promise<AppSettings>;
  };
  ai: {
    listProviders(): Promise<ProviderSummary[]>;
    getProviderStatus(providerId: AiProviderId): Promise<ProviderStatus>;
    connectProvider(input: ConnectProviderInput): Promise<ProviderStatus>;
    disconnectProvider(providerId: AiProviderId): Promise<ProviderStatus>;
    testConnection(providerId: AiProviderId): Promise<TestConnectionResult>;
    listModels(providerId: AiProviderId, capability: keyof AiProviderCapabilities): Promise<ProviderModelDescriptor[]>;
  };
  project: {
    /** Opens a file dialog and probes the video. Null when canceled. */
    selectVideo(): Promise<ProjectSource | null>;
    /**
     * Probes a video the user dropped onto the window. The preload resolves the
     * OS path of the File (webUtils), so the renderer never supplies a path itself.
     * Rejects when the file is not a supported video.
     */
    openDroppedVideo(file: File): Promise<ProjectSource>;
    /**
     * Last opened project, or null when none was saved. Returned even when the
     * source video is missing so captions are never lost (relink via selectVideo).
     */
    loadLast(): Promise<ProjectLoadResult | null>;
    /**
     * Persists the project to userData/projects/<id>.json (temp file + rename),
     * serialized in main. Saves older than the last saved revision are ignored.
     * Resolves with the revision that is on disk after the call.
     */
    save(project: ProjectDocument): Promise<{ savedRevision: number }>;
    /** Transcodes an H.264 preview for files Chromium cannot decode. Cancellable via jobs.cancel(jobId). */
    createPreviewProxy(request: { jobId: string; inputPath: string }): Promise<{ fileUrl: string }>;
    /**
     * Renders one frame of the source at `atMs` with the exact export ASS
     * pipeline (pixel-accurate preview). Returns a PNG data URL.
     */
    waveform(request: { jobId: string; inputPath: string }): Promise<Uint8Array>;
    renderPreviewFrame(request: {
      inputPath: string;
      atMs: number;
      videoWidth: number;
      videoHeight: number;
      text: string;
      style: SubtitleStyle;
      /**
       * Word lit at this frame when the style has word highlight on, as given by
       * activeWordIndex() in src/shared/word-highlight.ts. -1 or missing = none.
       */
      activeWordIndex?: number;
      /** Logo in the frame, the same settings the export uses. Missing or enabled: false = no logo. */
      watermark?: WatermarkSettings;
    }): Promise<{ dataUrl: string }>;
  };
  workflow: {
    transcribe(request: TranscribeClipRequest): Promise<TranscribeClipResult>;
    translate(request: TranslateCaptionsRequest): Promise<TranslateCaptionsResult>;
    /** Summarizes the transcript with the settings prompt. Cancellable via jobs.cancel(jobId). */
    summarize(request: SummarizeTranscriptRequest): Promise<SummarizeTranscriptResult>;
  };
  jobs: {
    cancel(jobId: string): Promise<void>;
    /** Subscribes to progress events; returns an unsubscribe function. */
    onProgress(listener: (event: JobProgressEvent) => void): () => void;
  };
  export: {
    selectOutputFolder(): Promise<SelectOutputFolderResult>;
    exportProject(request: ProjectExportRequest): Promise<ProjectExportResult>;
    showInFolder(path: string): Promise<void>;
  };
  media: {
    getFfmpegStatus(): Promise<FfmpegStatus>;
  };
  updates: {
    getState(): Promise<UpdateState>;
    check(): Promise<UpdateState>;
    download(): Promise<UpdateState>;
    /** Quits and installs a downloaded update. */
    install(): Promise<void>;
    onState(listener: (state: UpdateState) => void): () => void;
  };
  app: {
    getInfo(): Promise<{ version: string; platform: string; isPackaged: boolean }>;
    /** Opens the public source repository in the system browser. */
    openRepository(): Promise<void>;
    /**
     * Sets the Chromium page zoom of this window (1 = 100%). Applied in the
     * preload with webFrame, so it is local to the renderer and needs no IPC
     * channel. Factors are clamped to 0.5..2; non-finite values are ignored.
     */
    setZoomFactor(factor: number): void;
    /**
     * Registers the quit handshake. When main is about to quit it notifies the
     * renderer; the preload awaits every registered listener (e.g. flushing the
     * pending autosave) and reports a QuitReadyResult. A listener that rejects
     * means its data could NOT be saved: main then asks the user (Retry / Quit
     * without saving / Cancel) instead of silently quitting. Main waits for the
     * answer (renderers that never answer are skipped after a timeout; the
     * unsaved-work question itself waits for the user), then cancels and drains jobs, cleans temp files
     * and quits. Returns an unsubscribe function.
     */
    onPrepareQuit(listener: () => Promise<void> | void): () => void;
  };
};
