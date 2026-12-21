import { test, expect, _electron as electron } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { join } from 'node:path';

type RendererGlobal = typeof globalThis & {
  tajtlisha: {
    project: {
      selectVideo(): Promise<{ inputPath: string; width: number; height: number } | null>;
      createPreviewProxy(input: { jobId: string; inputPath: string }): Promise<{ fileUrl: string }>;
    };
  };
};

// The app starts in the system language, so the names are matched in all three UI languages.
const SETTINGS_NAME = /^(Settings|Podešavanja|Подешавања)$/;
const OPEN_VIDEO_NAME = /^(Open video|Otvori video|Отвори видео)$/;

test('launches Tajtlisha, shows the empty state and opens Settings as an overlay', async () => {
  const mainEntry = resolve(process.cwd(), 'out/main/index.js');
  test.skip(!existsSync(mainEntry), 'Run pnpm build before pnpm test:e2e.');

  const userDataDir = mkdtempSync(join(tmpdir(), 'tajtlisha-e2e-profile-'));
  const app = await electron.launch({ args: [mainEntry], env: { ...process.env, TAJTLISHA_USER_DATA_DIR: userDataDir } });
  try {
    const window = await app.firstWindow();
    await expect
      .poll(() =>
        window
          .evaluate(
            () => typeof (globalThis as { tajtlisha?: { project?: { selectVideo?: unknown } } }).tajtlisha?.project?.selectVideo
          )
          // The first window can still be on its initial blank page; loading the renderer destroys that context.
          .catch(() => 'loading')
      )
      .toBe('function');
    expect(
      await window.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
    ).toContain('tajtlisha-media:');

    const emptyCard = window.locator('.empty-card');
    await expect(emptyCard.getByRole('button', { name: OPEN_VIDEO_NAME })).toBeVisible();

    // force: skip the animation-frame stability check, which never completes while the
    // session is locked (the compositor stops drawing the window).
    await window.getByRole('button', { name: SETTINGS_NAME }).click({ force: true });
    const settings = window.getByRole('dialog');
    await expect(settings).toBeVisible();

    await settings.getByRole('button', { name: /^(Changelog|Istorija izmena|Историја измена)$/ }).click({ force: true });
    const releases = settings.locator('details');
    await expect(settings.locator('details[open]')).toHaveCount(1);
    await expect(releases.first().locator('li').first()).toBeVisible();
    await releases.nth(1).locator('summary').click({ force: true });
    await expect(releases.nth(1).locator('li').first()).toBeVisible();

    await window.keyboard.press('Escape');
    await expect(settings).toHaveCount(0);
    await expect(emptyCard).toBeVisible();
  } finally {
    await app.close();
    rmSync(userDataDir, { force: true, recursive: true });
  }
});

test('plays an ffmpeg preview proxy through the local media protocol', async () => {
  const mainEntry = resolve(process.cwd(), 'out/main/index.js');
  test.skip(!existsSync(mainEntry), 'Run pnpm build before pnpm test:e2e.');

  const tempFolder = mkdtempSync(join(tmpdir(), 'tajtlisha-e2e-media-'));
  const inputPath = join(tempFolder, 'source.mp4');
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:rate=24',
    '-t',
    '0.5',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    inputPath
  ]);

  const userDataDir = mkdtempSync(join(tmpdir(), 'tajtlisha-e2e-profile-'));
  const app = await electron.launch({ args: [mainEntry], env: { ...process.env, TAJTLISHA_USER_DATA_DIR: userDataDir } });
  try {
    const page = await app.firstWindow();
    // Main only processes videos opened through the app, so open it through the
    // real selectVideo handler with the native file dialog stubbed.
    await app.evaluate(({ dialog }, sourcePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [sourcePath] });
    }, inputPath);
    const source = await page.evaluate(() => (globalThis as RendererGlobal).tajtlisha.project.selectVideo());
    expect(source?.inputPath).toBe(inputPath);
    expect(source?.width).toBe(320);
    expect(source?.height).toBe(180);

    const preview = await page.evaluate(
      (sourcePath) =>
        (globalThis as RendererGlobal).tajtlisha.project.createPreviewProxy({
          jobId: crypto.randomUUID(),
          inputPath: sourcePath
        }),
      inputPath
    );
    const playback = await page.evaluate(
      (fileUrl) =>
        new Promise<{ code?: number; duration?: number; status: 'error' | 'loadedmetadata' | 'timeout' }>((resolvePlayback) => {
          const video = document.createElement('video');
          video.preload = 'metadata';
          video.onloadedmetadata = () => resolvePlayback({ status: 'loadedmetadata', duration: video.duration });
          video.onerror = () => resolvePlayback({ status: 'error', code: video.error?.code });
          video.src = fileUrl;
          document.body.append(video);
          globalThis.setTimeout(() => resolvePlayback({ status: 'timeout' }), 10000);
        }),
      preview.fileUrl
    );

    expect(playback.status).toBe('loadedmetadata');
    expect(playback.duration).toBeGreaterThan(0);
  } finally {
    await app.close();
    rmSync(tempFolder, { force: true, recursive: true });
    rmSync(userDataDir, { force: true, recursive: true });
  }
});

test('seeks an opened video and toggles playback with a click on the frame', async () => {
  const mainEntry = resolve(process.cwd(), 'out/main/index.js');
  test.skip(!existsSync(mainEntry), 'Run pnpm build before pnpm test:e2e.');

  const tempFolder = mkdtempSync(join(tmpdir(), 'tajtlisha-e2e-seek-'));
  const inputPath = join(tempFolder, 'clip.mp4');
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x568:rate=30',
    '-t',
    '10',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    inputPath
  ]);

  const userDataDir = mkdtempSync(join(tmpdir(), 'tajtlisha-e2e-profile-'));
  const app = await electron.launch({ args: [mainEntry], env: { ...process.env, TAJTLISHA_USER_DATA_DIR: userDataDir } });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ dialog }, sourcePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [sourcePath] });
    }, inputPath);
    await page.locator('.empty-card').getByRole('button', { name: OPEN_VIDEO_NAME }).click({ force: true });

    const video = page.locator('video');
    await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState), { timeout: 20000 }).toBeGreaterThan(0);

    // The media protocol must answer range requests, or Chromium cannot seek.
    const seek = await video.evaluate(async (element: HTMLVideoElement) => {
      const seekableEnd = element.seekable.length > 0 ? element.seekable.end(0) : 0;
      element.currentTime = 6;
      await new Promise((done) => {
        element.addEventListener('seeked', done, { once: true });
        globalThis.setTimeout(done, 5000);
      });
      return { seekableEnd, currentTime: element.currentTime };
    });
    expect(seek.seekableEnd).toBeGreaterThan(9);
    expect(seek.currentTime).toBeCloseTo(6, 1);

    // Play, pause, play again: the second play continues from the paused position.
    const isPaused = () => video.evaluate((element: HTMLVideoElement) => element.paused);
    const currentTime = () => video.evaluate((element: HTMLVideoElement) => element.currentTime);
    await video.click({ force: true });
    await expect.poll(isPaused).toBe(false);
    await page.waitForTimeout(1000);
    await video.click({ force: true });
    await expect.poll(isPaused).toBe(true);
    const pausedAt = await currentTime();
    expect(pausedAt).toBeGreaterThan(6.5);

    await video.click({ force: true });
    await expect.poll(isPaused).toBe(false);
    await page.waitForTimeout(300);
    expect(await currentTime()).toBeGreaterThanOrEqual(pausedAt);
    await video.click({ force: true });
    await expect.poll(isPaused).toBe(true);
  } finally {
    await app.close();
    rmSync(tempFolder, { force: true, recursive: true });
    rmSync(userDataDir, { force: true, recursive: true });
  }
});

test('shows decoded audio, edits the first caption on the timeline and zooms the track', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'tajtlisha-timeline-'));
  const inputPath = join(temp, 'tone.mp4');
  execFileSync('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=size=320x180:rate=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=16000', '-t', '8',
    '-c:v', 'libx264', '-c:a', 'aac', inputPath
  ]);
  const app = await electron.launch({
    args: [resolve('out/main/index.js'), '--mute-audio'],
    env: { ...process.env, TAJTLISHA_USER_DATA_DIR: temp }
  });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ dialog }, sourcePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [sourcePath] });
    }, inputPath);
    await page.locator('.empty-open').click({ force: true });
    const video = page.locator('video');
    const mute = page.locator('.studio-player .video-preview-volume button');
    await expect(mute).toBeVisible();
    const volume = page.locator('.studio-player .video-preview-volume-slider');
    for (const width of [1100, 1280]) {
      await page.setViewportSize({ width, height: 820 });
      await expect(volume).toHaveCSS('width', width === 1100 ? '60px' : '72px');
    }
    await page.keyboard.press('m');
    await expect(video).toHaveJSProperty('muted', true);
    await expect(mute).toHaveAttribute('aria-pressed', 'true');
    await mute.click({ force: true });
    await expect(video).toHaveJSProperty('muted', false);
    await volume.click();
    await expect(video).toHaveJSProperty('volume', 0.5);

    const wave = page.locator('canvas.waveform');
    await expect(wave).toBeVisible();
    await expect.poll(() => wave.evaluate((el: HTMLCanvasElement) => {
      const pixels = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data;
      return pixels.filter((_, i) => i % 4 === 3 && pixels[i] > 0).length;
    })).toBeGreaterThan(1000);

    await page.locator('.generate-actions > button').click({ force: true });
    const original = page.locator('textarea[data-column=original]');
    await original.fill('Test');
    const block = page.locator('.trim-caption');
    await expect(block).toHaveText('Test');
    await expect(page.locator('.subtitle-text')).toHaveText('Test');
    const track = (await page.locator('.trim-track').boundingBox())!;
    const drag = async (fraction: number, dx: number) => {
      const box = (await block.boundingBox())!;
      const x = box.x + box.width * fraction;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y, { steps: 6 });
      await page.mouse.up();
    };
    await drag(0.5, track.width / 4);
    await expect.poll(async () => (await block.boundingBox())!.x).toBeCloseTo(track.x + track.width / 4, -1);
    await drag(0.99, track.width / 8);
    await expect.poll(async () => (await block.boundingBox())!.width).toBeCloseTo(track.width * 3 / 8, -1);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await block.boundingBox())!.width).toBeCloseTo(track.width / 4, -1);
    // Cross the end twice. The next animation frame must still run after the first wrap.
    const loop = page.getByRole('button', { name: /^(Loop caption|Ponavljaj titl|Понављај титл)$/ });
    await loop.click({ force: true });
    await expect(loop).toHaveAttribute('aria-pressed', 'true');
    for (let i = 0; i < 2; i++) {
      await video.evaluate((el: HTMLVideoElement) => { el.currentTime = 3.96; });
      await expect.poll(() => video.evaluate((el: HTMLVideoElement) =>
        !el.paused && el.currentTime >= 1.99 && el.currentTime < 3
      )).toBe(true);
    }
    await page.locator('.transport-play').click({ force: true });
    await loop.click({ force: true });
    await page.locator('.studio-zoom button').last().click({ force: true });
    await expect.poll(async () => (await block.boundingBox())!.width).toBeCloseTo(track.width / 2, -1);
    await page.locator('.studio-tabs button').last().click({ force: true });
    await expect(page.locator('.style-presets')).toBeVisible();
    await expect(page.locator('video')).toBeVisible();
  } finally {
    await app.close();
    rmSync(temp, { recursive: true, force: true });
  }
});
