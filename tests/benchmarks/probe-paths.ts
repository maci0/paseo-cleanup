import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { classifyStaleWorkspaces, staleWorkspaceCandidates, staleWorkspaces, workspaceDirectory } from "../../client/stale-rules";

const count = Number(process.argv[2] ?? 100_000);
const before = process.argv.includes("--before");
const now = Date.parse("2026-12-09");
const workspaces = Array.from({ length: count }, (_, index) => ({
  id: String(index), projectId: "fixture", projectDisplayName: "Fixture",
  projectRootPath: `/paseo-cleanup-fixture-${index}`, name: String(index),
  activityAt: index === 0 ? "2026-11-01" : "2026-12-08",
}));
for (let sample = 0; sample < 5; sample++) {
  const start = performance.now();
  const candidates = before ? [] : Array.from(staleWorkspaceCandidates(workspaces, [], now));
  const paths = new Set(before ? workspaces.map(workspaceDirectory) : candidates.map(({ directory }) => directory));
  const missing = new Set<string>();
  for (const path of paths) if (!existsSync(path)) missing.add(path);
  const { stale } = before
    ? staleWorkspaces(workspaces, [], missing, now)
    : classifyStaleWorkspaces(candidates, missing);
  const elapsedMs = performance.now() - start;
  assert.equal(stale.length, 1);
  assert.equal(stale[0]?.id, "0");
  console.log(JSON.stringify({ count, before, probes: paths.size, elapsedMs }));
}
