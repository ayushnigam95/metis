const DEFAULTS = {
  endpoint: "http://localhost:11434",
  model: "",
  prompt:
    "Describe this image in detail. Mention key objects, text, people, and overall context.",
};

const $ = (id) => document.getElementById(id);

function setStatus(msg, kind) {
  const el = $("status");
  el.textContent = msg || "";
  el.className = "status" + (kind ? " " + kind : "");
}

function setConn(state) {
  const d = $("connDot");
  d.className =
    "dot" + (state === "ok" ? " ok" : state === "err" ? " err" : "");
}

async function loadSettings() {
  const s = await chrome.storage.sync.get({ ...DEFAULTS, chatgptToken: "" });
  $("endpoint").value = s.endpoint || DEFAULTS.endpoint;
  $("prompt").value = s.prompt || DEFAULTS.prompt;
  $("chatgptToken").value = s.chatgptToken || "";
  return s;
}

async function fetchModels(endpoint) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      { type: "METIS_OLLAMA_TAGS", endpoint },
      (resp) => {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError.message);
          return;
        }
        if (!resp || !resp.ok) {
          reject(resp?.error || "Unknown error");
          return;
        }
        resolve((resp.data.models || []).map((m) => m.name));
      },
    );
  });
}

async function refreshModels(selected) {
  const endpoint = $("endpoint").value.trim() || DEFAULTS.endpoint;
  const sel = $("model");
  sel.innerHTML = "";
  setStatus("Connecting to Ollama…");
  setConn("");
  try {
    const models = await fetchModels(endpoint);
    if (!models.length) {
      setStatus("No models installed. Try: ollama pull llama3.2-vision", "err");
      setConn("err");
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "— no models found —";
      sel.appendChild(opt);
      return;
    }
    for (const name of models) {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      sel.appendChild(opt);
    }
    if (selected && models.includes(selected)) sel.value = selected;
    setStatus("Connected. " + models.length + " model(s) available.", "ok");
    setConn("ok");
  } catch (e) {
    setStatus(
      "Could not reach Ollama at " + endpoint + ". Is it running?",
      "err",
    );
    setConn("err");
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "— unavailable —";
    sel.appendChild(opt);
  }
}

async function save() {
  const endpoint = $("endpoint").value.trim() || DEFAULTS.endpoint;
  const model = $("model").value;
  const prompt = $("prompt").value.trim() || DEFAULTS.prompt;
  const chatgptToken = $("chatgptToken").value.trim();
  await chrome.storage.sync.set({ endpoint, model, prompt, chatgptToken });
  setStatus("Saved.", "ok");
  setTimeout(() => setStatus(""), 1500);
}

document.addEventListener("DOMContentLoaded", async () => {
  const s = await loadSettings();
  await refreshModels(s.model);
  $("refreshBtn").addEventListener("click", async () => {
    await refreshModels($("model").value);
  });
  $("endpoint").addEventListener("change", async () => {
    await refreshModels($("model").value);
  });
  $("saveBtn").addEventListener("click", save);
});
