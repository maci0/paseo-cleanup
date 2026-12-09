import assert from "node:assert/strict";
import { staleWorkspaces } from "../../client/stale-rules";

const count = Number(process.argv[2] ?? 25_000);
const baseline = process.argv[3];
const classify: typeof staleWorkspaces = baseline ? (await import(baseline)).staleWorkspaces : staleWorkspaces;
const now = Date.parse("2026-12-09");
const agents = Array.from({ length: count }, (_, i) => ({
  id: String(i), title: null, provider: "fixture", cwd: "/work", workspaceId: "workspace",
  status: "idle", updatedAt: "2026-11-09",
}));
const workspaces = [{
  id: "workspace", projectId: "project", projectDisplayName: "Fixture", projectRootPath: "/work",
  name: "Main", activityAt: null,
}];
for (let sample = 0; sample < 5; sample++) {
  const start = performance.now();
  const result = classify(workspaces, agents, new Set(), now);
  const elapsedMs = performance.now() - start;
  assert.deepEqual(result.stale.map((workspace) => workspace.id), ["workspace"]);
  assert.equal(result.kept.length, 0);
  console.log(JSON.stringify({ count, baseline: Boolean(baseline), elapsedMs }));
}
