/** Agents, workspaces and projects with no activity for this long count as stale. */
export const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

/** The agent fields the rules read. */
export interface AgentFacts {
  id: string;
  title: string | null;
  provider: string;
  cwd: string | null;
  status: string;
  updatedAt: string;
  lastUserMessageAt?: string | null;
  archivedAt?: string | null;
  workspaceId?: string;
}

/** The workspace fields the rules read. */
export interface WorkspaceFacts {
  id: string;
  projectId: string;
  projectDisplayName: string;
  projectRootPath: string;
  workspaceDirectory?: string;
  name: string;
  pinnedAt?: string | null;
  archivingAt?: string | null;
  activityAt: string | null;
  lastUserMessageAt?: string | null;
  createdAt?: string;
  gitRuntime?: {
    isPaseoOwnedWorktree?: boolean;
    isDirty?: boolean | null;
    aheadBehind?: { ahead: number; behind: number } | null;
  } | null;
}

/** The project fields the rules read. */
export interface ProjectFacts {
  projectId: string;
  projectDisplayName: string;
  projectRootPath: string;
}

export interface StaleItem {
  id: string;
  label: string;
  detail: string;
  reason: string;
}

export interface KeptWorkspace {
  id: string;
  label: string;
  reason: string;
}

const ACTIVE_AGENT_STATUSES = new Set(["running", "initializing"]);

function ageMs(now: number, iso: string | null | undefined): number | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  return Number.isNaN(time) ? null : now - time;
}

function formatAge(ms: number): string {
  const days = Math.floor(ms / (24 * 60 * 60 * 1000));
  return days >= 1 ? `${days} d` : `${Math.floor(ms / (60 * 60 * 1000))} h`;
}

export function workspaceDirectory(workspace: WorkspaceFacts): string {
  return workspace.workspaceDirectory ?? workspace.projectRootPath;
}

/** Age of the newest of the given times; null when none parses. */
function newestAge(now: number, times: (string | null | undefined)[]): number | null {
  const ages = times.map((iso) => ageMs(now, iso)).filter((ms) => ms !== null);
  return ages.length > 0 ? Math.min(...ages) : null;
}

export function staleAgents(agents: AgentFacts[], now: number): StaleItem[] {
  const out: StaleItem[] = [];
  for (const agent of agents) {
    if (agent.archivedAt || ACTIVE_AGENT_STATUSES.has(agent.status)) continue;
    const age = newestAge(now, [agent.updatedAt, agent.lastUserMessageAt]);
    if (age === null || age < STALE_AFTER_MS) continue;
    out.push({
      id: agent.id,
      label: agent.title ?? agent.id,
      detail: `${agent.provider} · ${agent.cwd ?? "no directory"}`,
      reason: `${agent.status}, last update ${formatAge(age)} ago`,
    });
  }
  return out;
}

/**
 * Archiving a Paseo-owned worktree deletes its directory, so one is offered only when its directory
 * is already gone or git reports it clean with no commits ahead of its base. Unknown counts as unsafe.
 */
export function worktreeRisk(workspace: WorkspaceFacts, missing: boolean): string | null {
  const git = workspace.gitRuntime;
  if (missing || !git?.isPaseoOwnedWorktree) return null;
  if (git.isDirty !== false) return git.isDirty ? "uncommitted changes" : "dirty state unknown";
  const ahead = git.aheadBehind?.ahead;
  if (ahead === undefined || ahead === null) return "commits ahead of base unknown";
  return ahead > 0 ? `${ahead} commits not on its base branch` : null;
}

/**
 * A workspace is offered only when every activity signal is older than STALE_AFTER_MS: its own
 * activity time (null for every workspace in Paseo 0.15.4), its last user message, and each agent
 * in it by workspace id or directory. An archived agent counts by its last user message only, since
 * archiving bumps its update time. A missing folder never overrides recent activity, and a
 * workspace with no known time at all is not offered.
 */
export function staleWorkspaces(
  workspaces: WorkspaceFacts[],
  agents: AgentFacts[],
  missingPaths: Set<string>,
  now: number,
): { stale: StaleItem[]; kept: KeptWorkspace[] } {
  const busy = new Set<string | null | undefined>();
  const agentTimes = new Map<string, (string | null | undefined)[]>();
  for (const agent of agents) {
    const live = !agent.archivedAt;
    if (live && ACTIVE_AGENT_STATUSES.has(agent.status)) {
      busy.add(agent.workspaceId);
      busy.add(agent.cwd);
    }
    for (const key of [agent.workspaceId, agent.cwd]) {
      if (!key) continue;
      const times = agentTimes.get(key) ?? [];
      times.push(agent.lastUserMessageAt, live ? agent.updatedAt : null);
      agentTimes.set(key, times);
    }
  }
  const stale: StaleItem[] = [];
  const kept: KeptWorkspace[] = [];
  for (const workspace of workspaces) {
    const directory = workspaceDirectory(workspace);
    if (workspace.archivingAt || workspace.pinnedAt || busy.has(workspace.id) || busy.has(directory)) continue;
    const age =
      newestAge(now, [
        workspace.activityAt,
        workspace.lastUserMessageAt,
        ...(agentTimes.get(workspace.id) ?? []),
        ...(agentTimes.get(directory) ?? []),
      ]) ?? ageMs(now, workspace.createdAt);
    if (age === null || age < STALE_AFTER_MS) continue;
    const missing = missingPaths.has(directory);
    const reason = `${missing ? "folder missing, " : ""}no activity for ${formatAge(age)}`;
    const label = `${workspace.projectDisplayName} / ${workspace.name}`;
    const risk = worktreeRisk(workspace, missing);
    if (risk) {
      kept.push({ id: workspace.id, label, reason: `${reason}, kept: ${risk}` });
      continue;
    }
    stale.push({ id: workspace.id, label, detail: directory, reason });
  }
  return { stale, kept };
}

/** A project with no active workspace; removing it archives nothing else. */
export function staleProjects(
  projects: ProjectFacts[],
  workspaces: WorkspaceFacts[],
  missingPaths: Set<string>,
): StaleItem[] {
  const used = new Set(workspaces.filter((workspace) => !workspace.archivingAt).map((workspace) => workspace.projectId));
  return projects
    .filter((project) => !used.has(project.projectId))
    .map((project) => ({
      id: project.projectId,
      label: project.projectDisplayName,
      detail: project.projectRootPath,
      reason: missingPaths.has(project.projectRootPath) ? "folder missing, no workspaces" : "no workspaces",
    }));
}
