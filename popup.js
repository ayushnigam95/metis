const $ = id => document.getElementById(id);
let settings;
let setup;
let revision = 0;

function updateMode() {
  $("mode").textContent = !settings.enabled ? "Paused" : settings.selected.length ? "Enabled" : "Idle";
}

async function prepareModel(manual = false) {
  if (setup || settings.engine !== "chrome") return;
  const controller = setup = new AbortController();
  const { signal } = controller;
  revision++;
  $("download").hidden = true;
  $("error").textContent = "";
  try {
    // A direct download click goes straight to create() with user activation.
    if (!manual && !["downloadable", "downloading"].includes(await Metis.availability())) return;
    if (signal.aborted) return;
    $("setupLink").hidden = false;
    $("setupLink").textContent = "Open setup tab ↗";
    $("modelStatus").textContent = "Chrome AI · Starting…";
    $("status").textContent = "Waiting for progress. Open the setup tab to continue outside this popup.";
    const session = await Metis.createModel(signal, percent => {
      if (signal.aborted) return;
      $("modelStatus").textContent = "Chrome AI · Downloading " + percent + "%";
    });
    session.destroy();
  } catch (error) {
    if (!signal.aborted) $("error").textContent = "Chrome AI setup failed. " + error.message;
  } finally {
    if (setup === controller) setup = null;
    refreshStatus();
  }
}

function renderList(container, names, custom = false) {
  container.replaceChildren();
  for (const name of names) {
    const row = document.createElement("div");
    row.className = "row";
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = settings.selected.includes(name);
    input.onchange = () => {
      settings.selected = input.checked
        ? [...settings.selected, name]
        : settings.selected.filter(item => item !== name);
      save();
    };
    label.append(input, name);
    row.append(label);
    if (custom) {
      const remove = document.createElement("button");
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove " + name);
      remove.onclick = () => {
        settings.custom = settings.custom.filter(item => item !== name);
        settings.selected = settings.selected.filter(item => item !== name);
        renderList(container, settings.custom, true);
        save();
      };
      row.append(remove);
    } else {
      label.title = Metis.presets[name];
    }
    container.append(row);
  }
}

async function refreshStatus() {
  if (setup) return;
  const check = ++revision;
  if (!settings.enabled || !settings.selected.length) $("highlight").hidden = true;
  const state = settings.engine === "chrome" ? await Metis.availability() : "lite";
  if (check !== revision) return;
  const labels = {
    available: "Available",
    downloadable: "Download required",
    downloading: "Download pending",
    unavailable: "Unavailable",
  };
  $("modelStatus").textContent = state === "lite" ? "Metis Lite · No download required" : "Chrome AI · " + labels[state];
  const pending = state === "downloadable" || state === "downloading";
  $("download").hidden = !pending;
  $("download").textContent = state === "downloading" ? "Check progress" : "Download Chrome AI";
  $("setupLink").hidden = state === "lite";
  $("setupLink").textContent = state === "available" ? "Test Chrome AI ↗" : "Open setup tab ↗";
  const status = $("status");
  if (state === "unavailable") {
    status.textContent = "Check Chrome AI support in chrome://on-device-internals.";
    return;
  }
  if (state === "downloadable") {
    status.textContent = "Download the model now or select a topic to start setup.";
    return;
  }
  if (state === "downloading") {
    status.textContent = "Chrome reports a download. Open the setup tab to check progress or retry.";
    return;
  }
  if (!settings.enabled) return status.textContent = "Paused. All posts are visible.";
  if (!settings.selected.length) return status.textContent = "Select a topic to start filtering.";
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const feed = await chrome.runtime.sendMessage({ type: "metis:connect", tabId: tab.id })
    .catch(error => ({ problem: error.message }));
  if (check !== revision) return;
  $("highlight").hidden = !feed?.readable;
  $("highlight").onclick = async () => {
    const count = await chrome.tabs.sendMessage(tab.id, "metis:highlight", { frameId: 0 }).catch(() => 0);
    if (count) window.close();
    else refreshStatus();
  };
  if (!feed || feed.problem) {
    status.textContent = feed?.problem || "Connection failed. Reload Metis in chrome://extensions.";
    return;
  }
  if (feed.onFeed && state === "lite" && !feed.checked) {
    status.textContent = !feed.detected ? "Connected · No post cards detected yet. Scroll the home feed." :
      !feed.readable ? "Connected · Found cards but no readable post text or images." :
      "Connected · " + feed.readable + " posts found. Checking nearby posts…";
    return;
  }
  if (feed?.checked && state === "lite") {
    status.textContent = "Connected · " + feed.checked + " posts checked · " + feed.hidden + " hidden";
    if (settings.images) {
      status.textContent += " · " + feed.images + " images checked";
      if (feed.reading) status.textContent += " · Reading image…";
      if (feed.errors) status.textContent += " · " + feed.errors + " image errors";
    }
    return;
  }
  status.textContent = feed?.needsSetup
    ? "Click the Metis setup button in the LinkedIn feed."
    : feed?.status || "Open your feed, or refresh LinkedIn after installing Metis.";
}

async function save() {
  if (settings.enabled && settings.selected.length) prepareModel();
  updateMode();
  $("error").textContent = "";
  try {
    await chrome.storage.local.set(settings);
    await refreshStatus();
  } catch {
    $("error").textContent = "Couldn't update filters. Reopen Metis and try again.";
  }
}

async function init() {
  settings = await chrome.storage.local.get(Metis.defaults);
  $("images").checked = settings.images;
  $("images").onchange = () => {
    settings.images = $("images").checked;
    save();
  };
  $("imageOption").hidden = settings.engine === "chrome";
  $("engine").value = settings.engine;
  $("hint").hidden = settings.engine === "chrome";
  $("engine").onchange = () => {
    setup?.abort();
    setup = null;
    settings.engine = $("engine").value;
    $("imageOption").hidden = settings.engine === "chrome";
    $("hint").hidden = settings.engine === "chrome";
    save();
  };
  $("download").onclick = () => prepareModel(true);
  $("enabled").checked = settings.enabled;
  updateMode();
  $("enabled").onchange = () => {
    settings.enabled = $("enabled").checked;
    save();
  };
  renderList($("presets"), Object.keys(Metis.presets));
  renderList($("custom"), settings.custom, true);
  document.querySelector("form").onsubmit = event => {
    event.preventDefault();
    const name = $("topic").value.trim().replace(/\s+/g, " ");
    if (!name) return $("error").textContent = "Enter a topic.";
    const names = [...Object.keys(Metis.presets), ...settings.custom];
    if (names.some(item => item.toLowerCase() === name.toLowerCase())) {
      $("error").textContent = "That filter already exists.";
      return;
    }
    if (settings.custom.length >= 12) return $("error").textContent = "You can save up to 12 custom topics.";
    settings.custom.push(name);
    settings.selected.push(name);
    $("topic").value = "";
    renderList($("custom"), settings.custom, true);
    save();
  };
  refreshStatus();
  setInterval(refreshStatus, 1500);
}
init();
