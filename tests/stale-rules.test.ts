import { describe, expect, it } from "bun:test";
import {
  type AgentFacts,
  STALE_AFTER_MS,
  staleAgents,
  staleProjects,
  staleWorkspaces,
  type WorkspaceFacts,
  worktreeRisk,
} from "../client/stale-rules";

const NOW = Date.parse("2026-11-13T12:00:00Z");
const OLD = new Date(NOW - STALE_AFTER_MS - 1000).toISOString();
const FRESH = new Date(NOW - 1000).toISOString();

function agent(over: Partial<AgentFacts>): AgentFacts {
  return { id: "a", title: "t", provider: "claude", cwd: "/w", status: "idle", updatedAt: OLD, ...over };
}

function workspace(over: Partial<WorkspaceFacts>): WorkspaceFacts {
  return {
    id: "w",
    projectId: "p",
    projectDisplayName: "proj",
    projectRootPath: "/proj",
    workspaceDirectory: "/proj/wt",
    name: "main",
    activityAt: OLD,
    ...over,
  };
}

const cleanWorktree = { isPaseoOwnedWorktree: true, isDirty: false, aheadBehind: { ahead: 0, behind: 3 } };

describe("staleAgents", () => {
  it("lists idle agents past the threshold and skips fresh, running and archived ones", () => {
    const result = staleAgents(
      [
        agent({ id: "old" }),
        agent({ id: "fresh", updatedAt: FRESH }),
        agent({ id: "running", status: "running" }),
        agent({ id: "archived", archivedAt: OLD }),
      ],
      NOW,
    );
    expect(result.map((item) => item.id)).toEqual(["old"]);
  });
});

it("keeps waiting agents and their workspaces out of the stale scan", () => {
  const agents = [
    agent({ id: "waiting", workspaceId: "waiting", waitingOn: 2 }),
    agent({ id: "legacy", workspaceId: "legacy", backgroundWork: { count: 1 } }),
    agent({ id: "settled", workspaceId: "settled", waitingOn: 0, backgroundWork: { count: 1 } }),
  ];
  const workspaces = agents.map(({ id }) => workspace({ id, workspaceDirectory: `/work/${id}` }));

  expect(staleAgents(agents, NOW).map(({ id }) => id)).toEqual(["settled"]);
  expect(staleWorkspaces(workspaces, agents, new Set(), NOW).stale.map(({ id }) => id)).toEqual(["settled"]);
});

describe("worktreeRisk", () => {
  it("refuses a dirty, unknown or ahead worktree and allows a clean one", () => {
    expect(worktreeRisk(workspace({ gitRuntime: { ...cleanWorktree, isDirty: true } }), false)).toBe(
      "uncommitted changes",
    );
    expect(worktreeRisk(workspace({ gitRuntime: { ...cleanWorktree, isDirty: null } }), false)).toBe(
      "dirty state unknown",
    );
    expect(worktreeRisk(workspace({ gitRuntime: { ...cleanWorktree, aheadBehind: { ahead: 2, behind: 0 } } }), false)).toBe(
      "2 commits not on its base branch",
    );
    expect(worktreeRisk(workspace({ gitRuntime: { ...cleanWorktree, aheadBehind: null } }), false)).toBe(
      "commits ahead of base unknown",
    );
    expect(worktreeRisk(workspace({ gitRuntime: cleanWorktree }), false)).toBeNull();
  });

  it("allows a worktree whose folder is already gone and any non-worktree workspace", () => {
    expect(worktreeRisk(workspace({ gitRuntime: { ...cleanWorktree, isDirty: true } }), true)).toBeNull();
    expect(worktreeRisk(workspace({ gitRuntime: { isPaseoOwnedWorktree: false, isDirty: true } }), false)).toBeNull();
  });
});

describe("staleWorkspaces", () => {
  it("offers old workspaces, keeps risky worktrees, skips busy and pinned ones", () => {
    const { stale, kept } = staleWorkspaces(
      [
        workspace({ id: "old" }),
        workspace({ id: "fresh", activityAt: FRESH }),
        workspace({ id: "missing", workspaceDirectory: "/gone" }),
        workspace({ id: "dirty", gitRuntime: { ...cleanWorktree, isDirty: true } }),
        workspace({ id: "busy" }),
        workspace({ id: "pinned", pinnedAt: OLD }),
      ],
      [agent({ id: "x", status: "running", workspaceId: "busy" })],
      new Set(["/gone"]),
      NOW,
    );
    expect(stale.map((item) => item.id)).toEqual(["old", "missing"]);
    expect(kept.map((item) => item.id)).toEqual(["dirty"]);
  });

  // Paseo 0.15.4 sends activityAt: null for every workspace, so activity must come from elsewhere.
  it("keeps an old workspace with a recent agent update or user message", () => {
    const created = { activityAt: null, createdAt: OLD };
    const { stale } = staleWorkspaces(
      [
        workspace({ id: "agent-used", ...created }),
        workspace({ id: "messaged", ...created, lastUserMessageAt: FRESH }),
        workspace({ id: "idle", ...created }),
      ],
      [
        agent({ id: "x", workspaceId: "agent-used", updatedAt: FRESH }),
        agent({ id: "y", workspaceId: "idle", updatedAt: FRESH, archivedAt: FRESH }),
      ],
      new Set(),
      NOW,
    );
    expect(stale.map((item) => item.id)).toEqual(["idle"]);
  });

  it("keeps recent workspaces by any agent signal, even with a missing folder", () => {
    const created = { activityAt: null, createdAt: OLD };
    const { stale, kept } = staleWorkspaces(
      [
        workspace({ id: "by-cwd", ...created, workspaceDirectory: "/cwd-only" }),
        workspace({ id: "archived-msg", ...created }),
        workspace({ id: "gone-recent", activityAt: FRESH, workspaceDirectory: "/gone" }),
        workspace({ id: "gone-old", workspaceDirectory: "/gone2" }),
      ],
      [
        agent({ id: "x", cwd: "/cwd-only", updatedAt: FRESH }),
        agent({ id: "y", workspaceId: "archived-msg", archivedAt: FRESH, lastUserMessageAt: FRESH }),
      ],
      new Set(["/gone", "/gone2"]),
      NOW,
    );
    expect(stale.map((item) => item.id)).toEqual(["gone-old"]);
    expect(kept).toEqual([]);
  });
});

describe("staleAgents by message", () => {
  it("skips an agent with a recent user message", () => {
    expect(staleAgents([agent({ lastUserMessageAt: FRESH })], NOW)).toEqual([]);
  });
});

describe("staleProjects", () => {
  it("lists only projects with no active workspace", () => {
    const result = staleProjects(
      [
        { projectId: "p", projectDisplayName: "used", projectRootPath: "/proj" },
        { projectId: "q", projectDisplayName: "empty", projectRootPath: "/gone" },
      ],
      [workspace({ projectId: "p" })],
      new Set(["/gone"]),
    );
    expect(result).toEqual([{ id: "q", label: "empty", detail: "/gone", reason: "folder missing, no workspaces" }]);
  });
});
