import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../src/renderer/src/App';
import { caption, makeProject, SOURCE } from './editor/fixtures';
import { createWindowApi, type FakeWindowApi } from './editor/fakeWindowApi';

function installApi(fake: FakeWindowApi): void {
  window.tajtlisha = fake.api;
}

/** Open the AI tab even when the project starts in review. */
async function aiPanel(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: 'AI tools' }));
  return waitFor(() => {
    const panel = document.querySelector<HTMLElement>('.generate-panel');
    expect(panel).not.toBeNull();
    return panel as HTMLElement;
  });
}

afterEach(() => {
  delete (window as { tajtlisha?: unknown }).tajtlisha;
});

describe('App shell', () => {
  let fake: FakeWindowApi;

  beforeEach(() => {
    fake = createWindowApi();
    installApi(fake);
  });

  it('loads the last project and shows its captions and clip name', async () => {
    render(<App />);

    expect(await screen.findByDisplayValue('Zdravo svima')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Danas idemo na more')).toBeInTheDocument();
    expect(document.querySelector('.topbar-clip')?.textContent).toBe('intro.mp4');
    expect(document.querySelector('.topbar-clip')).toHaveAttribute('title', SOURCE.inputPath);
  });

  it('keeps edits on cancel and saves a fresh empty project on close', async () => {
    render(<App />);
    const field = await screen.findByDisplayValue('Zdravo svima');
    fireEvent.change(field, { target: { value: 'Edited' } });
    const close = screen.getByRole('button', { name: 'Close video' });
    fireEvent.click(close);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByDisplayValue('Edited')).toBeInTheDocument();
    fireEvent.click(close);
    const dialog = await screen.findByRole('dialog', { name: 'Close this video?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close video' }));
    await screen.findByText('No clip open');
    expect(fake.save).toHaveBeenCalledWith(expect.objectContaining({
      source: null, captions: [], trim: { startMs: 0, endMs: 0 }
    }));
    expect(screen.queryByRole('button', { name: 'Close video' })).toBeNull();
    expect(screen.getByTitle('Undo (Ctrl+Z)')).toBeDisabled();
  });

  it('cancels active work only on confirmation and ignores late results', async () => {
    fake = createWindowApi({ project: makeProject({ captions: [] }) });
    installApi(fake);
    let finish!: (value: unknown) => void;
    fake.transcribe.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(<App />);
    fireEvent.click(within(await aiPanel()).getByRole('button', { name: 'Transcribe' }));
    await waitFor(() => expect(fake.transcribe).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Close video' }));
    const dialog = await screen.findByRole('dialog', { name: 'Close this video?' });
    expect(dialog).toHaveTextContent('cancel the current job');
    expect(fake.cancel).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close video' }));
    await screen.findByText('No clip open');
    expect(fake.cancel).toHaveBeenCalledTimes(1);
    await act(async () => finish({ language: 'en', captions: [caption('late', 0, 2000, 'Late')] }));
    expect(screen.getByText('No clip open')).toBeInTheDocument();
    expect(document.querySelector('.app-jobs')).toBeNull();
  });

  it('does not merge hidden rows or remove an edited search result until blur', async () => {
    fake = createWindowApi({ project: makeProject({ captions: [
      caption('one', 0, 2000, 'Match one'),
      caption('hidden', 2000, 4000, 'Unrelated'),
      caption('three', 4000, 6000, 'Match three')
    ] }) });
    installApi(fake);
    render(<App />);
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'match' } });
    expect(screen.queryByDisplayValue('Unrelated')).toBeNull();
    expect(screen.getByRole('button', { name: 'Merge' })).toBeDisabled();
    expect(screen.getAllByRole('button', { name: 'Merge with next caption' })[0]).toBeDisabled();
    const field = screen.getByDisplayValue('Match one');
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'Revised' } });
    expect(field).toBeInTheDocument();
    fireEvent.blur(field);
    expect(field).not.toBeInTheDocument();
  });

  it('keeps the project mounted while Settings is open', async () => {
    render(<App />);
    await screen.findByDisplayValue('Zdravo svima');

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(await screen.findByRole('dialog', { name: 'Settings' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close settings' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument());
    expect(screen.getByDisplayValue('Zdravo svima')).toBeInTheDocument();
  });

  it('changes the logo from the preview and opens its settings directly', async () => {
    render(<App />);
    const show = await screen.findByRole('checkbox', { name: 'Show logo' });
    expect(show).toBeChecked();
    const size = screen.getByRole('slider', { name: 'Size' });
    fireEvent.change(size, { target: { value: '11' } });
    expect(size).toHaveValue('11');
    fireEvent.click(show);
    expect(show).not.toBeChecked();
    expect(screen.queryByRole('slider', { name: 'Size' })).toBeNull();
    for (const name of ['Top right', 'Top left', 'Logo settings']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    fireEvent.click(show);
    expect(screen.getByRole('slider', { name: 'Size' })).toHaveValue('11');
    const right = screen.getByRole('button', { name: 'Top right' });
    fireEvent.click(right);
    expect(show).toBeChecked();
    expect(right).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Top left' }));
    expect(right).toHaveAttribute('aria-pressed', 'false');
    expect(fake.api.settings.update).toHaveBeenLastCalledWith({
      watermark: expect.objectContaining({ enabled: true, position: 'top_left', sizePercent: 11 })
    });
    fireEvent.click(screen.getByRole('button', { name: 'Logo settings' }));
    const dialog = await screen.findByRole('dialog', { name: 'Settings' });
    expect(within(dialog).getByRole('switch', { name: 'Logo on video' })).toBeChecked();
  });

  it('drops the exact frame when the logo settings change, because the old logo is burned into it', async () => {
    render(<App />);
    await screen.findByDisplayValue('Zdravo svima');

    fireEvent.click(screen.getByRole('button', { name: 'Exact frame' }));
    expect(await screen.findByText('Exact preview')).toBeInTheDocument();
    expect(fake.api.project.renderPreviewFrame).toHaveBeenCalledWith(
      expect.objectContaining({ watermark: expect.objectContaining({ enabled: true }) })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const dialog = await screen.findByRole('dialog', { name: 'Settings' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Logo' }));
    fireEvent.click(await within(dialog).findByRole('switch', { name: 'Logo on video' }));

    await waitFor(() => expect(screen.queryByText('Exact preview')).not.toBeInTheDocument());
  });

  it('shows the empty state with Open video and the FFmpeg status when no clip is open', async () => {
    fake = createWindowApi({ project: null });
    installApi(fake);
    render(<App />);

    const card = await waitFor(() => {
      const element = document.querySelector<HTMLElement>('.empty-card');
      expect(element).not.toBeNull();
      return element as HTMLElement;
    });
    expect(within(card).getByRole('button', { name: 'Open video' })).toBeInTheDocument();
    expect(within(card).getByText('or drag a video file here')).toBeInTheDocument();
    expect(within(card).getByText('FFmpeg is ready')).toBeInTheDocument();
  });

  it('shows a blocking error with retry when settings cannot load', async () => {
    fake.api.settings.get = () => Promise.reject(new Error('settings file is locked'));
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Settings could not be loaded' })).toBeInTheDocument();
    expect(screen.getByText('settings file is locked')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('asks for the video when the saved file is missing and relinks it without dropping captions', async () => {
    fake = createWindowApi();
    fake.loadLast.mockResolvedValueOnce({ project: makeProject(), sourceStatus: 'missing' });
    installApi(fake);
    fake.selectVideo.mockResolvedValueOnce({ ...SOURCE, inputPath: '/clips/moved.mp4', fileUrl: 'tajtlisha-media://moved' });
    render(<App />);

    expect(await screen.findByText('The video file was moved or changed.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Find video' }));

    await waitFor(() => expect(screen.queryByText('The video file was moved or changed.')).toBeNull());
    expect(screen.getByDisplayValue('Zdravo svima')).toBeInTheDocument();
    expect(document.querySelector('.topbar-clip')?.textContent).toBe('moved.mp4');
    expect(document.querySelector('.topbar-clip')).toHaveAttribute('title', '/clips/moved.mp4');
  });

  it('transcribes into empty captions and sends the line limit for the frame', async () => {
    fake = createWindowApi({ project: makeProject({ captions: [] }) });
    installApi(fake);
    fake.transcribe.mockResolvedValueOnce({
      language: 'sr-Latn',
      captions: [caption('t1', 0, 2000, 'Novi titl')],
      timingSource: 'word'
    });
    render(<App />);

    fireEvent.click(within(await aiPanel()).getByRole('button', { name: 'Transcribe' }));

    expect(await screen.findByDisplayValue('Novi titl')).toBeInTheDocument();
    expect(fake.transcribe).toHaveBeenCalledWith(
      expect.objectContaining({
        inputPath: SOURCE.inputPath,
        trim: { startMs: 0, endMs: 12000 },
        providerId: 'openai',
        modelId: 'whisper-1',
        language: 'sr-Latn',
        maxCharsPerLine: expect.any(Number),
        maxLinesPerCaption: 2
      })
    );
  });

  it('translates the newly committed transcript with its detected language and returns to editing', async () => {
    fake = createWindowApi({ project: makeProject({ captions: [], sourceLanguage: undefined }) });
    installApi(fake);
    fake.transcribe.mockResolvedValueOnce({
      language: 'de', captions: [caption('new', 0, 2000, 'Guten Tag')], timingSource: 'word'
    });
    fake.translate.mockResolvedValueOnce({ translations: [{ id: 'new', text: 'Hello' }] });
    render(<App />);
    fireEvent.click(within(await aiPanel()).getByRole('button', { name: 'Transcribe and translate' }));
    expect(await screen.findByDisplayValue('Hello')).toBeInTheDocument();
    expect(fake.translate).toHaveBeenCalledWith(expect.objectContaining({
      sourceLanguage: 'de', targetLanguage: 'en', captions: [{ id: 'new', text: 'Guten Tag' }]
    }));
    expect(screen.getByRole('button', { name: 'Captions' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps originals after cancellation of the translation phase', async () => {
    fake = createWindowApi({ project: makeProject({ captions: [] }) });
    installApi(fake);
    fake.transcribe.mockResolvedValueOnce({
      language: 'de', captions: [caption('new', 0, 2000, 'Guten Tag')], timingSource: 'word'
    });
    let rejectTranslation!: (reason: Error) => void;
    fake.translate.mockImplementationOnce(() => new Promise((_, reject) => { rejectTranslation = reject; }));
    render(<App />);
    fireEvent.click(within(await aiPanel()).getByRole('button', { name: 'Transcribe and translate' }));
    await waitFor(() => expect(fake.translate).toHaveBeenCalledTimes(1));
    const { jobId } = fake.translate.mock.calls[0][0] as { jobId: string };
    act(() => fake.emitProgress({ jobId, stage: 'translating', progress: 0.42 }));
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42');
    expect(screen.getByText('42%')).toBeInTheDocument();
    expect(document.querySelector('.trim-caption.is-issue')).toBeNull();
    expect(document.querySelector('.process-languages')).toHaveTextContent('GermanEnglish');
    expect(document.querySelectorAll('.process-step.done')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(fake.cancel).toHaveBeenCalledWith(jobId);
    rejectTranslation(new Error('[JOB_CANCELED]'));
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Captions' }));
    expect(await screen.findByDisplayValue('Guten Tag')).toBeInTheDocument();
  });

  it('ignores a transcription that finished after the video was replaced', async () => {
    fake = createWindowApi({ project: makeProject({ captions: [] }) });
    installApi(fake);
    let finish: (value: unknown) => void = () => undefined;
    fake.transcribe.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    fake.selectVideo.mockResolvedValueOnce({ ...SOURCE, inputPath: '/clips/other.mp4', fileUrl: 'tajtlisha-media://other' });
    render(<App />);

    fireEvent.click(within(await aiPanel()).getByRole('button', { name: 'Transcribe' }));
    await waitFor(() => expect(fake.transcribe).toHaveBeenCalled());

    // The project has a video, so opening another one asks first.
    fireEvent.click(screen.getByRole('button', { name: 'Open video' }));
    const dialog = await screen.findByRole('dialog', { name: 'Open another video?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open video' }));
    await waitFor(() => expect(fake.selectVideo).toHaveBeenCalled());

    finish({ language: 'sr-Latn', captions: [caption('t1', 0, 2000, 'Stari titl')], timingSource: 'word' });

    expect(
      await screen.findByText('The project or video changed while the job ran. The result was not applied.')
    ).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Stari titl')).toBeNull();
  });

  it('shows the AppError message for a failed job and keeps the detail expandable', async () => {
    fake.transcribe.mockRejectedValueOnce(
      new Error("Error invoking remote method 'workflow:transcribe': Error: [PROVIDER_AUTH_FAILED] Invalid key")
    );
    render(<App />);
    await screen.findByDisplayValue('Zdravo svima');

    fireEvent.click(within(await aiPanel()).getByRole('button', { name: 'Transcribe again' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Transcribe' }));

    expect(
      await screen.findByText('The AI provider rejected the API key. Check it in Settings.')
    ).toBeInTheDocument();
    expect(screen.getByText('Details')).toBeInTheDocument();
    expect(screen.getByText('Invalid key')).toBeInTheDocument();
  });

  it('exports with the trim, languages and outputs from the project and shows the created files', async () => {
    render(<App />);
    await screen.findByDisplayValue('Zdravo svima');

    fireEvent.click(screen.getByTitle('Export (Ctrl+E)'));
    const dialog = await screen.findByRole('dialog', { name: 'Export subtitles' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Export' }));

    await waitFor(() =>
      expect(fake.exportProject).toHaveBeenCalledWith(
        expect.objectContaining({
          inputPath: SOURCE.inputPath,
          outputFolder: '/exports',
          baseName: 'intro',
          videoWidth: 720,
          videoHeight: 1280,
          trim: { startMs: 0, endMs: 12000 },
          sourceLanguage: 'sr-Latn',
          targetLanguage: 'en',
          outputs: { originalSrt: true, translationSrt: true, video: 'translation' },
          overwritePolicy: 'ask',
          jobId: expect.any(String)
        })
      )
    );
    const created = await within(dialog).findByRole('region', { name: 'Created files' });
    expect(within(created).getByText('intro.sr-Latn.srt')).toBeInTheDocument();
    expect(within(created).getByText('intro.en.srt')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close video' }));
    await screen.findByText('No clip open');
  });

  it('asks again after editing an exported version', async () => {
    render(<App />);
    const field = await screen.findByDisplayValue('Zdravo svima');
    fireEvent.click(screen.getByTitle('Export (Ctrl+E)'));
    const dialog = await screen.findByRole('dialog', { name: 'Export subtitles' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Export' }));
    await within(dialog).findByRole('region', { name: 'Created files' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    fireEvent.change(field, { target: { value: 'Changed after export' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close video' }));
    expect(await screen.findByRole('dialog', { name: 'Close this video?' })).toHaveTextContent('not been exported');
  });

  it('undoes with Ctrl+Z outside text fields but not inside a textarea', async () => {
    render(<App />);
    await screen.findByDisplayValue('Zdravo svima');

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete caption' })[0]);
    await waitFor(() => expect(screen.queryByDisplayValue('Zdravo svima')).toBeNull());

    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(await screen.findByDisplayValue('Zdravo svima')).toBeInTheDocument();

    // Inside a text field the native undo keeps working, so the project must not undo again.
    fireEvent.keyDown(screen.getByDisplayValue('Danas idemo na more'), { key: 'z', ctrlKey: true });
    expect(screen.getByDisplayValue('Zdravo svima')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Danas idemo na more')).toBeInTheDocument();
  });
});
