const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const load = name => readFileSync(require.resolve("../" + name + ".js"), "utf8");
const { Metis, MetisLite } = runInNewContext(load("filters") + load("lite") + "({Metis, MetisLite})");
const classify = MetisLite.compile(Object.keys(Metis.presets));

test("Lite is the default and runs without a LanguageModel API", () => {
  assert.equal(Metis.defaults.engine, "lite");
  assert.equal(MetisLite.compile([])("Apply now"), null);
});

for (const [topic, text] of [
  ["Marketing", "Our campaign doubled brand engagement."],
  ["Marketing", "Lessons from #LeadGeneration"],
  ["HR", "Employee retention starts with managers."],
  ["HR", "New policies for the workplace"],
  ["Job openings", "We’re hiring engineers in Mumbai!"],
  ["Job openings", "Join our team. Apply now."],
  ["Sales", "Book a demo to see our platform."],
  ["Career updates", "I’m excited to share that I joined Acme!"],
  ["Events", "Join us at the Bengaluru developer meetup."],
]) {
  test(topic + " — " + text, () => assert.equal(classify(text), topic));
}

test("unrelated posts and repeated weak signals stay visible", () => {
  for (const text of ["A new database engine", "My first conference was last year.",
    "https://example.org/marketing/seo", "Brand, brand, brand!", "My hiring experience", "Thread about threats"]) {
    assert.equal(classify(text), null, text);
  }
  assert.equal(MetisLite.compile(["HR"])("We are hiring backend engineers"), null);
});

test("custom topics support alternatives, case, plural forms and whole words", () => {
  const custom = "cricket, Virat Kohli";
  const match = MetisLite.compile([custom, "Crypto price predictions", "AI", "the"]);
  assert.equal(match("Virat Kohli’s Alibaug home"), custom);
  assert.equal(match("A cricket match"), custom);
  assert.equal(match("A price prediction for CRYPTO"), "Crypto price predictions");
  assert.equal(match("New AI techniques"), "AI");
  assert.equal(match("The train is never late"), null);
  assert.equal(match("The cost of crypto"), null);
});

test("Hawabaaji catches engagement bait and combinations of bragging signals", () => {
  const match = MetisLite.compile(["Hawabaaji"]);
  for (const text of [
    "Comment YES to get my free blueprint",
    "Nobody believed in me. Now I am a self-made millionaire!",
    "I made 1 crore in just 30 days",
  ]) assert.equal(match(text), "Hawabaaji");
  for (const text of [
    "I'm excited to start a new position at Acme.",
    "I agree with this article about public transport.",
    "Our annual revenue was 1 crore.",
    "My experience of hustle culture at work",
  ]) assert.equal(match(text), null);
  assert.equal(MetisLite.compile(["Sales"])("Comment YES"), null);
});

test("reconnecting in the same tab reuses both classifier modules", () => {
  const { createContext, runInContext } = require("node:vm");
  const tab = createContext({});
  function inject() {
    for (const file of ["filters", "lite"]) runInContext(load(file), tab, { filename: file + ".js" });
    return runInContext("({ Metis, MetisLite })", tab);
  }
  const initial = inject();
  const repeated = inject();
  assert.equal(repeated.Metis, initial.Metis);
  assert.equal(repeated.MetisLite, initial.MetisLite);
  assert.equal(repeated.MetisLite.compile(["Marketing"])("Brand marketing"), "Marketing");
});
