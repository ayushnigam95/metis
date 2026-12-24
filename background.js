// Serialize work across tabs so there is only one OCR worker and one model.
let queue = Promise.resolve();

async function analyze(url) {
  if (!await chrome.offscreen.hasDocument()) {
    await chrome.offscreen.createDocument({
      url: "vision.html", reasons: ["WORKERS", "BLOBS"],
      justification: "Decode LinkedIn image blobs and run bundled OCR in a worker.",
    });
  }
  return chrome.runtime.sendMessage({ type: "metis:vision", url });
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === "metis:idle" && sender.url === chrome.runtime.getURL("vision.html")) {
    queue = queue.then(() => chrome.offscreen.closeDocument()).catch(() => {});
    return;
  }
  if (msg.type !== "metis:image" || !sender.url?.startsWith("https://www.linkedin.com/feed")) return;
  if (!/^https:\/\/([a-z0-9-]+\.)+licdn\.com\//i.test(msg.url)) return;
  queue = queue.then(() => analyze(msg.url)).then(reply, () => reply({ failed: true }));
  return true;
});

// Existing tabs do not automatically receive new content scripts on reload.
const connecting = new Map();
async function connectTab(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.url) return { problem: "Chrome withheld access. Allow Metis on www.linkedin.com, then reopen the popup." };
  if (!tab.url.startsWith("https://www.linkedin.com/")) {
    return { problem: "Open your LinkedIn home feed to check filtering." };
  }
  const ping = () => chrome.tabs.sendMessage(tabId, "metis:status", { frameId: 0 });
  const existing = await ping().catch(() => null);
  if (existing) return existing;
  const target = { tabId };
  const [script] = chrome.runtime.getManifest().content_scripts;
  await chrome.scripting.insertCSS({ target, files: script.css });
  await chrome.scripting.executeScript({ target, files: script.js });
  return await ping();
}

function ensureConnected(tabId) {
  if (!connecting.has(tabId)) {
    const pending = connectTab(tabId)
      .catch(error => ({ problem: "Could not connect to LinkedIn. " + error.message }))
      .finally(() => connecting.delete(tabId));
    connecting.set(tabId, pending);
  }
  return connecting.get(tabId);
}

chrome.runtime.onInstalled.addListener(async () => {
  const tabs = await chrome.tabs.query({ url: "https://www.linkedin.com/*" });
  for (const tab of tabs) {
    if (tab.status === "complete" && !tab.discarded) await ensureConnected(tab.id);
  }
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.type !== "metis:connect" || sender.url !== chrome.runtime.getURL("popup.html")) return;
  ensureConnected(message.tabId).then(reply);
  return true;
});
