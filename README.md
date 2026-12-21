# Tajtlisha

**Create, translate, and fine-tune subtitles for short videos on Linux and Windows.**

Open an MP4, generate a first draft with AI, and review each line while the clip plays. Export subtitles as separate SRT files or save a new video with captions built in.

[**Download Tajtlisha**](https://github.com/blonestar/tajtlisha/releases/latest) · [What's new](CHANGELOG.md) · [View full-size screenshot](docs/images/tajtlisha-editor.png)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/tajtlisha-editor.png">
  <img src="docs/images/tajtlisha-demo.gif" alt="Editing a caption in Tajtlisha, changing its style, and checking the result in the video preview above the audio waveform">
</picture>

## Why Tajtlisha?

A translation can be accurate and still be hard to read. A sentence that takes two seconds to say might need twice as long to read in another language.

We built Tajtlisha so you can make those decisions while watching the clip. Loop a line, compare it with the original, shorten the translation, and drag the caption edge to the next pause in the audio. You can see and hear the result before you export.

## Caption your first clip

[Download the latest release](https://github.com/blonestar/tajtlisha/releases/latest) for **Linux** (AppImage or Debian package) or **Windows** (x64 installer). FFmpeg comes bundled with the app.

1. **Open your video.** Select an MP4 and trim the beginning or end if needed. Your source file stays unchanged.
2. **Generate a draft.** Set up your AI providers in **Settings → Connectors**. In **AI tools**, choose the spoken language, then transcribe the clip or select **Transcribe and translate** for a second language.
3. **Review the captions.** Search both tracks, filter for lines that need attention, and adjust timing on the audio waveform.
4. **Check the look.** Open **Style** and preview the captions over the video. Try a bright scene and a dark one to check readability.

## Choose your export

- **SRT subtitles** — Save the original, the translation, or both as separate files. Choose this when viewers should be able to switch captions on or off in a compatible player.
- **MP4 with burned-in captions** — Save a new video with your chosen track and styling always visible. This works well for social feeds and players without subtitle controls.

## Work with an AI assistant

Connect a trusted desktop assistant through **Settings → MCP** to review captions or run an export in the open project. You can follow its progress in the editor. Try asking it to review a translation before making changes.

> Find translated captions that are too long to read in the time available. Show me the original, the translation, and a shorter alternative for each one.
