import assert from "node:assert/strict";
import { listWithoutParentOutcome, withoutParentOutcome } from "../../server/stuck";

const [path, baseline] = process.argv.slice(2);
assert(path);
const cached = baseline === "--cached";
const scan: typeof withoutParentOutcome = cached
  ? listWithoutParentOutcome
  : baseline ? (await import(baseline)).withoutParentOutcome : withoutParentOutcome;
const candidates = Array.from({ length: 1_000 }, (_, index) => ({
  toolUseId: `toolu_${String(index).padStart(5, "0")}`,
}));
if (cached) await scan(path, candidates);
for (let sample = 0; sample < 3; sample++) {
  const start = performance.now();
  const result = await scan(path, candidates);
  const elapsedMs = performance.now() - start;
  assert.deepEqual(result, candidates.filter((_, index) => index % 2));
  console.log(JSON.stringify({ baseline: Boolean(baseline && !cached), cached, elapsedMs }));
}
