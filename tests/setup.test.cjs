const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const source = readFileSync(require.resolve("../setup.js"), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup(api) {
  const ui = {};
  let timer;
  runInNewContext(source, {
    AbortController,
    Metis: api,
    navigator: { onLine: true },
    document: { getElementById: id => ui[id] = {} },
    setTimeout(callback, ms) {
      assert.equal(ms, 60000);
      return timer = callback;
    },
    clearTimeout(handle) {
      if (handle === timer) timer = null;
    },
  });
  return { ui, expire: () => timer() };
}

test("a stale request reconnects once when Chrome finishes installing", async () => {
  let calls = 0;
  let released = false;
  const { ui, expire } = setup({
    availability: async () => calls ? "available" : "downloading",
    createModel: async signal => {
      if (++calls === 1) return new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)));
      return { destroy() { released = true; } };
    },
    classify: async () => "Job openings",
  });
  await flush();
  await expire();
  await flush();
  assert.equal(calls, 2);
  assert.equal(released, true);
  assert.equal(ui.title.textContent, "Chrome AI is ready");
});

test("a pending download stays retryable without repeated session creation", async () => {
  let calls = 0;
  const { ui, expire } = setup({
    availability: async () => "downloading",
    createModel: () => { calls++; return new Promise(() => {}); },
  });
  await flush();
  await expire();
  assert.equal(calls, 1);
  assert.equal(ui.start.hidden, false);
  assert.match(ui.detail.textContent, /Broker State/);
});

test("a session with a failed classification does not report ready", async () => {
  const { ui } = setup({
    availability: async () => "available",
    createModel: async () => ({ destroy() {} }),
    classify: async () => { throw Error("invalid output"); },
  });
  await flush();
  assert.match(ui.title.textContent, /classification failed/);
  assert.match(ui.detail.textContent, /invalid output/);
});
