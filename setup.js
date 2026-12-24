const title = document.getElementById("title");
const detail = document.getElementById("detail");
const progress = document.getElementById("progress");
const start = document.getElementById("start");
let request;

function render(heading, message, action) {
  title.textContent = heading;
  detail.textContent = message;
  start.hidden = !action;
  if (action) start.textContent = action;
}

async function connect(recovered = false) {
  // Retry only replaces this tab's session request. Chrome owns the download.
  request?.abort();
  const controller = request = new AbortController();
  const { signal } = controller;
  progress.hidden = true;
  render("Waiting for Chrome", "Keep this tab open. No progress reported yet.");
  let last = -1;
  let timer;
  let session;
  let finished = false;
  function watch() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (session) {
        render("Model test is taking longer than expected",
          "Chrome started a session but has not returned a classification yet.", "Retry test");
        return;
      }
      const checkpoint = last;

      render("No progress update for 60 seconds",
        "Chrome may still be working. Wait or reconnect to check the download.", "Retry setup");
      const state = await Metis.availability();
      if (signal.aborted || finished || session || last !== checkpoint) return;
      // Chrome may complete installation without resolving the old request.
      if (state === "available" && !recovered) return connect(true);
      const guidance = {
        downloading: "Chrome still reports a pending download. Check Broker State for any errors.",
        downloadable: "Chrome still needs the model. Click Retry setup to request it again.",
        unavailable: "Chrome now reports that on-device AI is unavailable. Check Broker State.",
        available: "Chrome reports an installed model but the session did not start.",
      };
      detail.textContent = navigator.onLine ? guidance[state] : "You appear to be offline. Reconnect and retry setup.";
    }, 60000);
  }
  watch();
  try {
    session = await Metis.createModel(signal, percent => {
      if (signal.aborted || finished || session || percent <= last) return;
      last = percent;
      watch();
      progress.hidden = false;
      progress.value = percent;
      render(percent === 100 ? "Starting model…" : "Download · " + percent + "%",
        "Keep this tab open until Chrome starts the model.");
    });
    if (signal.aborted) return;
    progress.hidden = true;
    render("Testing Chrome AI…", "Classifying a sample job announcement on this device.");
    watch();
    const topic = await Metis.classify(session,
      "We are hiring three software engineers. Apply for our open positions today.",
      ["Job openings", "Events"], signal);
    if (signal.aborted) return;
    if (topic !== "Job openings") {
      render("Model responded, but missed the sample",
        "Expected Job openings. Received " + (topic || "no match") + ".", "Retry test");
      return;
    }
    render("Chrome AI is ready", "The sample was classified as Job openings. You can now use your LinkedIn filters.");
  } catch (error) {
    if (signal.aborted) return;
    progress.hidden = true;
    if (session) {
      render("Model started but classification failed", error.name + " · " + error.message, "Retry test");
    } else if (error.name === "NotAllowedError") {
      render("Chrome needs a click", "Click below to start or reconnect to the download.", "Continue setup");
    } else {
      render("Setup failed", error.name + " · " + error.message, "Retry setup");
    }
  } finally {
    finished = true;
    clearTimeout(timer);
    session?.destroy();
  }
}

async function init() {
  const state = await Metis.availability();
  if (state === "unavailable") {
    render("Chrome AI unavailable", "Check the device diagnostics below.", "Retry setup");
  } else if (state === "downloadable") {
    render("Download Chrome AI", "Keep this tab open while Chrome installs the model.", "Start download");
  } else {
    connect();
  }
}

start.onclick = () => connect();
init();
