import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import { transcriptStatus } from "../../server/stuck";

const [path, baseline] = process.argv.slice(2);
assert(path);
const status: typeof transcriptStatus = baseline ? (await import(baseline)).transcriptStatus : transcriptStatus;
const { size } = await stat(path);
for (let sample = 0; sample < 5; sample++) {
  const start = performance.now();
  const result = await status(path, size);
  const elapsedMs = performance.now() - start;
  assert.equal(result, "completed");
  console.log(JSON.stringify({ baseline: Boolean(baseline), elapsedMs }));
}
