const asset = name => chrome.runtime.getURL("vendor/" + name);
let worker, model, labels, idle;
const cache = new Map();

async function readText(canvas) {
  worker ??= await Tesseract.createWorker("eng", 1, {
    workerPath: asset("worker.min.js"),
    corePath: asset("tesseract-core-simd-lstm.wasm.js"),
    langPath: asset(""), workerBlobURL: false, cacheMethod: "none",
  });
  const { data } = await worker.recognize(canvas, { tessedit_pageseg_mode: "11" });
  return data.confidence >= 45 ? data.text.slice(0, 2500) : "";
}

async function objects(canvas) {
  if (!model) {
    await tf.setBackend("cpu");
    labels = await (await fetch(asset("labels.json"))).json();
    model = await tf.loadLayersModel(asset("model.json"));
  }
  const scores = tf.tidy(() => {
    const pixels = tf.browser.fromPixels(canvas);
    const input = tf.image.resizeBilinear(pixels, [224, 224]).div(127.5).sub(1).expandDims();
    return model.predict(input).dataSync();
  });
  const best = scores.indexOf(Math.max(...scores));
  const names = scores[best] >= 0.30 ? labels[best].split(", ") : [];
  // Combine probability across dog and domestic cat breeds.
  for (const [first, end, name] of [[151, 269, "dog"], [281, 286, "cat"]]) {
    if (scores.slice(first, end).reduce((sum, score) => sum + score, 0) >= 0.45) {
      names.push(name, name + "s");
    }
  }
  return names.join(" ");
}

async function inspect(url) {
  if (cache.has(url)) return cache.get(url);
  const response = await fetch(url, {
    credentials: "omit", redirect: "error", signal: AbortSignal.timeout(10000),
  });
  const limit = 8 * 1024 * 1024;
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/") ||
      Number(response.headers.get("content-length")) > limit) throw Error("Unsupported image");
  const blob = await response.blob();
  if (blob.size > limit) throw Error("Image too large");
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const result = {};
  try { result.text = await readText(canvas); }
  catch (error) { console.warn("Metis OCR failed", error.name); result.failed = true; }
  try { if ((result.text?.trim().length || 0) < 16) result.objects = await objects(canvas); }
  catch (error) { console.warn("Metis object recognition failed", error.name); result.failed = true; }
  if (!result.failed) {
    if (cache.size >= 40) cache.delete(cache.keys().next().value);
    cache.set(url, result);
  }
  return result;
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type !== "metis:vision" || sender.tab) return;
  clearTimeout(idle);
  inspect(msg.url).then(reply, () => reply({ failed: true })).finally(() => {
    idle = setTimeout(() => chrome.runtime.sendMessage({ type: "metis:idle" }), 45000);
  });
  return true;
});
