import { usePaseo, useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { listStuckRpc, type ScanAgent } from "../shared/purge";

/** Shared by the screen and the sidebar row so both read one scan. */
export const STUCK_QUERY_KEY = ["stuck-subagents"];
/** The sidebar count refreshes on this cadence; a purge or Rescan refreshes it at once. */
const REFRESH_MS = 5 * 60 * 1000;
const AGENT_PAGE_LIMIT = 200;

type Paseo = ReturnType<typeof usePaseo>;

/** Unarchived Claude agents with a session, read over the app's own host connection. */
async function claudeAgents(paseo: Paseo): Promise<ScanAgent[]> {
  const agents: ScanAgent[] = [];
  let cursor: string | undefined;
  do {
    const page = await paseo.agents.list({
      includeBackground: true,
      page: { limit: AGENT_PAGE_LIMIT, ...(cursor ? { cursor } : {}) },
    });
    for (const { agent } of page.entries) {
      const sessionId = agent.runtimeInfo?.sessionId ?? agent.persistence?.sessionId ?? null;
      if (agent.provider !== "claude" || agent.archivedAt || !sessionId) continue;
      agents.push({
        agentId: agent.id,
        sessionId,
        title: agent.title ?? null,
        cwd: agent.cwd ?? null,
        running: agent.status === "running",
      });
    }
    cursor = page.pageInfo.hasMore ? (page.pageInfo.nextCursor ?? undefined) : undefined;
  } while (cursor);
  return agents;
}

export function useStuckSubagents() {
  const paseo = usePaseo();
  const listStuck = useRpc(listStuckRpc);
  return useQuery({
    queryKey: STUCK_QUERY_KEY,
    queryFn: async () => listStuck({ agents: await claudeAgents(paseo) }),
    refetchInterval: REFRESH_MS,
  });
}
