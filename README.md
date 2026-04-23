# Metis — Ollama Image Analyzer (Chrome Extension)

Analyze any image on a web page **in-place** (no new tab or window) using your **locally running Ollama** vision models. Streamed responses, draggable overlay, hover button, and right-click menu.

## Features

- Right-click any image → **Analyze image with Metis**
- Hover any image (≥60×60px) → click the floating **◎** button
- Streaming, in-page overlay — no new tab, no popup
- Pick any installed Ollama **vision model** from the extension popup
- Custom default prompt + per-image ad-hoc prompts
- Copy / Stop / Drag the overlay

## Prerequisites

1. Install [Ollama](https://ollama.com) and make sure it's running:
   ```bash
   ollama serve
   ```
2. Pull a vision-capable model, e.g.:
   ```bash
   ollama pull llama3.2-vision
   # or
   ollama pull llava
   # or
   ollama pull moondream
   # or
   ollama pull qwen2.5vl
   ```

## Install (unpacked)

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and select this folder (`metis/`)
4. (Optional) Pin the extension from the puzzle-piece menu

> **Icons**: Drop `icon16.png`, `icon32.png`, `icon48.png`, `icon128.png` into `icons/`. Chrome will still load the extension without them, but the toolbar icon will appear blank.

## Configure

Click the extension icon:

- **Ollama endpoint** — defaults to `http://localhost:11434`
- **Vision model** — auto-populated from `/api/tags`; click **Refresh** to re-fetch
- **Default prompt** — used when you don't supply an ad-hoc prompt

Click **Save**.

## Use

- **Right-click** any image on a page → **Analyze image with Metis**
- Or **hover** an image and click the floating **◎** in the top-right corner
- The overlay appears in the bottom-right. Type a custom prompt and press **Enter** (or ▶) to re-run on the same image.

## CORS / Localhost note

Chrome extensions can talk to `http://localhost:11434` from the background service worker because of the `host_permissions` declared in `manifest.json`. If you changed your Ollama port or host, update **both** the popup's endpoint field **and** `host_permissions` in `manifest.json`, then reload the extension.

If Ollama refuses the connection from the extension origin, start it with:

```bash
OLLAMA_ORIGINS="chrome-extension://*" ollama serve
```

## File layout

```
metis/
├── manifest.json      # MV3 manifest
├── background.js      # service worker: context menu + streams Ollama
├── content.js         # in-page overlay + hover button
├── content.css        # overlay styles
├── popup.html         # settings UI
├── popup.js           # model list + save
├── icons/             # (optional) toolbar icons
└── README.md
```

## Privacy

Nothing leaves your machine. All requests go from the extension to your local Ollama endpoint.
