import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Static checks on the UI source. The Forge UI Kit components only render
// inside an Atlassian product, so the cheapest reliable guard is to verify
// the props we pass actually exist on the component types we depend on.
const source = readFileSync(new URL("../src/frontend/index.jsx", import.meta.url), "utf8");

test("uses a Label element for every input (UI Kit 2 has no label prop)", () => {
  // A `label=` prop on Textfield/TextArea would be silently dropped.
  assert.doesNotMatch(source, /<(Textfield|TextArea)[^>]*\slabel=/s);
  assert.match(source, /<Label labelFor=/);
});

test("UI Kit inputs read the value from the event", () => {
  assert.match(source, /event\?\.target\?\.value/);
  // Only UI Kit inputs receive an event. `<Textfield onChange={(value) => ...}>`
  // would treat the event object as a string. Our own <Field onChange> is a
  // different contract and is checked by its call sites.
  const tags = [...source.matchAll(/<(Textfield|TextArea)\b[\s\S]*?\/>/g)].map((match) => match[0]);
  assert.ok(tags.length >= 2, "expected Textfield/TextArea usages");
  for (const tag of tags) {
    assert.doesNotMatch(tag, /onChange=\{\(value\)/, `UI Kit input gets a raw value handler: ${tag}`);
    assert.match(tag, /onChange=\{\(event\)/, `UI Kit input should read the event: ${tag}`);
  }
});

test("every resolver invoked from the UI is defined in the backend", async () => {
  const backend = await import("../src/index.js");
  const invoked = [...source.matchAll(/invoke\("([a-zA-Z0-9]+)"/g)].map((match) => match[1]);
  assert.ok(invoked.length > 0, "expected the UI to invoke resolvers");
  // Resolver definitions are registered on the handler, not as named exports,
  // so check the source of the backend for each define() call.
  const backendSource = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  for (const name of new Set(invoked)) {
    assert.match(backendSource, new RegExp(`resolver\\.define\\("${name}"`), `missing resolver ${name}`);
  }
  assert.equal(typeof backend.handler, "function");
});

test("UI never formats money with floats", () => {
  // toFixed / Number() on payout amounts would reintroduce rounding bugs.
  assert.doesNotMatch(source, /toFixed\(/);
  assert.doesNotMatch(source, /parseFloat\(/);
});
