import { usePaseo, useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { missingPathsRpc } from "../shared/cleanup";
import {
  type KeptWorkspace,
  type StaleItem,
  staleAgents,
  staleProjects,
  staleWorkspaces,
  workspaceDirectory,
} from "./stale-rules";

export type { KeptWorkspace, StaleItem } from "./stale-rules";

export const STALE_QUERY_KEY = ["stale-items"];
const PAGE_LIMIT = 200;

type Paseo = ReturnType<typeof usePaseo>;
type Agent = Awaited<ReturnType<Paseo["agents"]["list"]>>["entries"][number]["agent"];
type Workspace = Awaited<ReturnType<Paseo["workspaces"]["list"]>>["entries"][number];

export interface StaleScan {
  agents: StaleItem[];
  workspaces: StaleItem[];
  /** Stale by age or a missing folder, but archiving would delete work: never offered. */
  keptWorkspaces: KeptWorkspace[];
  projects: StaleItem[];
}

async function allAgents(paseo: Paseo): Promise<Agent[]> {
  const out: Agent[] = [];
  let cursor: string | undefined;
  do {
    const page = await paseo.agents.list({
      includeBackground: true,
      page: { limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) },
    });
    out.push(...page.entries.map((entry) => entry.agent));
    cursor = page.pageInfo.hasMore ? (page.pageInfo.nextCursor ?? undefined) : undefined;
  } while (cursor);
  return out;
}

async function allWorkspaces(paseo: Paseo): Promise<Workspace[]> {
  const out: Workspace[] = [];
  let cursor: string | undefined;
  do {
    const page = await paseo.workspaces.list({
      includeBackground: true,
      page: { limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) },
    });
    out.push(...page.entries);
    cursor = page.pageInfo.hasMore ? (page.pageInfo.nextCursor ?? undefined) : undefined;
  } while (cursor);
  return out;
}

export function useStaleItems(enabled: boolean) {
  const paseo = usePaseo();
  const missingPathsCall = useRpc(missingPathsRpc);
  return useQuery({
    queryKey: STALE_QUERY_KEY,
    enabled,
    queryFn: async (): Promise<StaleScan> => {
      const [agents, workspaces, projectList] = await Promise.all([
        allAgents(paseo),
        allWorkspaces(paseo),
        paseo.projects.list(),
      ]);
      const paths = [
        ...workspaces.map(workspaceDirectory),
        ...projectList.projects.map((project) => project.projectRootPath),
      ];
      const { missing } = await missingPathsCall({ paths: [...new Set(paths)] });
      const missingSet = new Set(missing);
      const now = Date.now();
      const { stale, kept } = staleWorkspaces(workspaces, agents, missingSet, now);
      return {
        agents: staleAgents(agents, now),
        workspaces: stale,
        keptWorkspaces: kept,
        projects: staleProjects(projectList.projects, workspaces, missingSet),
      };
    },
  });
}
