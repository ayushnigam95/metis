// Proxy Ollama API requests for popup (avoids CORS)
chrome.runtime.onMessage.addListener(async (msg, sender, sendResponse) => {
  if (msg && msg.type === "METIS_OLLAMA_TAGS") {
    try {
      const endpoint = (msg.endpoint || DEFAULTS.endpoint).replace(/\/+$/, "");
      const res = await fetch(endpoint + "/api/tags", { method: "GET" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      sendResponse({ ok: true, data });
    } catch (e) {
      sendResponse({ ok: false, error: e?.message || String(e) });
    }
    return true; // async
  }
  // Handle model request from content script
  if (msg && msg.type === "GET_MODEL") {
    chrome.storage.sync.get(["model"], (result) => {
      sendResponse({ model: result.model || DEFAULTS.model });
    });
    return true; // async
  }
});
// Background service worker: manages context menu and streams from Ollama.

const DEFAULTS = {
  endpoint: "http://localhost:11434",
  model: "",
  prompt:
    "Describe this image in detail. Mention key objects, text, people, and overall context.",
};

const MENU_ID = "metis-analyze-image";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: "Analyze image with Metis",
    contexts: ["image"],
  });
});

async function ensureContentScript(tabId, frameId) {
  try {
    await chrome.scripting.insertCSS({
      target: { tabId, frameIds: frameId != null ? [frameId] : undefined },
      files: ["content.css"],
    });
  } catch (e) {
    // CSS insertion may fail on restricted pages; continue and let JS injection surface the real error.
  }
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: frameId != null ? [frameId] : undefined },
    files: ["content.js"],
  });
}

async function dispatchAnalyze(tabId, frameId, imageUrl) {
  const payload = { type: "METIS_ANALYZE", imageUrl };
  const opts = frameId != null ? { frameId } : undefined;
  try {
    await chrome.tabs.sendMessage(tabId, payload, opts);
  } catch (e) {
    // Content script not injected yet — inject and retry.
    try {
      await ensureContentScript(tabId, frameId);
      await chrome.tabs.sendMessage(tabId, payload, opts);
    } catch (e2) {
      console.error("[Metis] Could not reach content script:", e2);
      // Last resort: show a browser notification-style alert via executeScript.
      try {
        await chrome.scripting.executeScript({
          target: { tabId, frameIds: frameId != null ? [frameId] : undefined },
          func: (msg) => alert("Metis: " + msg),
          args: [
            "Unable to start analysis on this page. Chrome may block extensions here (e.g. chrome://, Web Store, PDF viewer, or some file:// pages).",
          ],
        });
      } catch {}
    }
  }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab?.id) return;
  if (!info.srcUrl) {
    console.warn("[Metis] Context menu click had no srcUrl", info);
    return;
  }
  await dispatchAnalyze(tab.id, info.frameId, info.srcUrl);
});

// Fetch an image URL and return base64 (no data: prefix).
async function fetchImageAsBase64(imageUrl) {
  if (imageUrl.startsWith("data:")) {
    const comma = imageUrl.indexOf(",");
    return imageUrl.slice(comma + 1);
  }
  const res = await fetch(imageUrl, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch image: HTTP " + res.status);
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  // Chunked btoa to avoid call stack overflow on big images.
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

// Stream generate from Ollama, forwarding chunks to the requesting tab via a Port.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "metis-stream") return;

  let aborted = false;
  const controller = new AbortController();

  port.onDisconnect.addListener(() => {
    aborted = true;
    try {
      controller.abort();
    } catch {}
  });

  port.onMessage.addListener(async (msg) => {
    if (msg?.type !== "start") return;
    const { imageUrl, promptOverride } = msg;

    try {
      const s = await chrome.storage.sync.get(DEFAULTS);
      const endpoint = (s.endpoint || DEFAULTS.endpoint).replace(/\/+$/, "");
      const model = s.model || DEFAULTS.model;
      const prompt = (promptOverride || s.prompt || DEFAULTS.prompt).trim();

      if (!model) {
        port.postMessage({
          type: "error",
          message:
            "No model selected. Open the Metis popup and pick a vision model.",
        });
        port.postMessage({ type: "done" });
        return;
      }

      // Tell the content script the actual model used
      port.postMessage({ type: "model", model });

      port.postMessage({ type: "status", message: "Fetching image…" });
      const b64 = await fetchImageAsBase64(imageUrl);

      port.postMessage({ type: "status", message: "Asking " + model + "…" });

      const res = await fetch(endpoint + "/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          prompt,
          images: [b64],
          stream: true,
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const text = await res.text().catch(() => "");
        throw new Error(
          "Ollama HTTP " + res.status + (text ? ": " + text.slice(0, 200) : ""),
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";

      while (!aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          try {
            const obj = JSON.parse(line);
            if (obj.response)
              port.postMessage({ type: "token", text: obj.response });
            if (obj.error)
              port.postMessage({ type: "error", message: String(obj.error) });
            if (obj.done) {
              port.postMessage({ type: "done" });
              return;
            }
          } catch {
            // ignore malformed chunks
          }
        }
      }
      port.postMessage({ type: "done" });
    } catch (e) {
      if (!aborted) {
        port.postMessage({ type: "error", message: e?.message || String(e) });
        port.postMessage({ type: "done" });
      }
    }
  });
});
