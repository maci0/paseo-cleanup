import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { usePaseo, useRpc } from "@getpaseo/plugin/client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { purgeStuckRpc, type StuckAgent } from "../shared/purge";
import { deleteProjectRpc } from "../shared/cleanup";
import { StaleSection } from "./stale-section";
import { STALE_QUERY_KEY, useStaleItems } from "./stale";
import { STUCK_QUERY_KEY, useStuckSubagents } from "./stuck-query";

function formatIdle(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} d`;
}

export function StuckScreen({ theme, layout }: PluginScreenProps) {
  const paseo = usePaseo();
  const purgeStuck = useRpc(purgeStuckRpc);
  const queryClient = useQueryClient();
  const stuck = useStuckSubagents();
  const stale = useStaleItems(true);
  const deleteProject = useRpc(deleteProjectRpc);
  const rescan = async () => {
    const result = await stale.refetch({ throwOnError: true });
    if (!result.data) throw new Error("rescan returned no data");
    return result.data;
  };
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: STUCK_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: STALE_QUERY_KEY });
  };
  const purge = useMutation({
    mutationFn: async (agent: StuckAgent) => {
      const { subagents, ...scan } = agent;
      const result = await purgeStuck({ agent: scan, taskIds: subagents.map((sub) => sub.taskId) });
      // Reopening replays the transcripts; a running turn would be interrupted, so only reload when idle.
      const reloaded = result.purged.length > 0 && !agent.running;
      if (reloaded) await paseo.agents.ref(agent.agentId).reload();
      return { purged: result.purged.length, reloaded };
    },
    onSettled: refresh,
  });
  const reload = useMutation({
    mutationFn: (agentId: string) => paseo.agents.ref(agentId).reload(),
    onSettled: refresh,
  });

  const styles = useMemo(
    () => ({
      screen: { flex: 1, backgroundColor: theme.colors.surface0 },
      body: { padding: layout.compact ? 16 : 24, gap: layout.compact ? 12 : 16 },
      text: { color: theme.colors.foreground },
      muted: { color: theme.colors.foregroundMuted },
      error: { color: theme.colors.statusDanger },
      card: {
        padding: 12,
        gap: 8,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
      },
      row: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8 },
      button: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 6, backgroundColor: theme.colors.accent },
      buttonText: { color: theme.colors.accentForeground },
      quiet: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 6, backgroundColor: theme.colors.surface2 },
    }),
    [theme, layout.compact],
  );

  const busy = purge.isPending || reload.isPending;

  const renderAgent = (agent: StuckAgent) => (
    <View key={agent.agentId} style={styles.card}>
      <Text style={styles.text}>{agent.title ?? agent.agentId}</Text>
      {agent.cwd ? <Text style={styles.muted}>{agent.cwd}</Text> : null}
      {agent.subagents.map((sub) => (
        <Text key={sub.taskId} style={styles.muted}>
          {`• ${sub.title} (${sub.taskId}), silent ${formatIdle(sub.idleMs)}`}
        </Text>
      ))}
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Purge ${agent.subagents.length} stuck subagents`}
          disabled={busy}
          style={styles.button}
          onPress={() => purge.mutate(agent)}
        >
          <Text style={styles.buttonText}>{`Purge ${agent.subagents.length}`}</Text>
        </Pressable>
        {agent.running ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reload agent now, interrupting its running turn"
            disabled={busy}
            style={styles.quiet}
            onPress={() => reload.mutate(agent.agentId)}
          >
            <Text style={styles.text}>Reload agent (interrupts its turn)</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );

  const purgeNote = purge.data
    ? purge.data.reloaded
      ? `Purged ${purge.data.purged}; the agent was reloaded.`
      : `Purged ${purge.data.purged}. The agent is running, so the track updates at its next reload.`
    : null;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.body}>
      <Text style={styles.muted}>
        Subagents whose Claude transcript has no outcome and has been silent for over an hour. Purging
        records Claude's own interrupt marker in each transcript, so Paseo shows them as canceled.
      </Text>
      <View style={styles.row}>
        <Pressable accessibilityRole="button" accessibilityLabel="Rescan" disabled={busy} style={styles.quiet} onPress={refresh}>
          <Text style={styles.text}>Rescan</Text>
        </Pressable>
      </View>
      {stuck.isPending ? <Text style={styles.muted}>Scanning…</Text> : null}
      {stuck.error ? <Text style={styles.error}>{String(stuck.error)}</Text> : null}
      {purge.error ? <Text style={styles.error}>{String(purge.error)}</Text> : null}
      {reload.error ? <Text style={styles.error}>{String(reload.error)}</Text> : null}
      {purgeNote ? <Text style={styles.text}>{purgeNote}</Text> : null}
      {stuck.data && stuck.data.agents.length === 0 ? <Text style={styles.text}>No stuck subagents.</Text> : null}
      {stuck.data?.agents.map(renderAgent)}
      {stuck.data && stuck.data.unresolved > 0 ? (
        <Text style={styles.muted}>{`${stuck.data.unresolved} Claude agents had no session transcript to scan.`}</Text>
      ) : null}
      <Text style={styles.muted}>
        Agents and workspaces with no activity for 7 days, and projects with no workspaces. Archiving keeps
        an agent or workspace in history. A worktree with uncommitted or unmerged work is never offered.
      </Text>
      {stale.isPending ? <Text style={styles.muted}>Scanning agents, workspaces and projects…</Text> : null}
      {stale.error ? <Text style={styles.error}>{String(stale.error)}</Text> : null}
      {stale.data ? (
        <>
          <StaleSection
            theme={theme}
            title="Stale agents"
            verb="Archive"
            items={stale.data.agents}
            clean={(id) => paseo.agents.ref(id).archive()}
            rescan={async () => (await rescan()).agents}
            onDone={refresh}
          />
          <StaleSection
            theme={theme}
            title="Stale workspaces"
            verb="Archive"
            items={stale.data.workspaces}
            kept={stale.data.keptWorkspaces}
            clean={(id) => paseo.workspaces.archive(id)}
            rescan={async () => (await rescan()).workspaces}
            onDone={refresh}
          />
          <StaleSection
            theme={theme}
            title="Stale projects"
            verb="Remove"
            items={stale.data.projects}
            clean={(id) => deleteProject({ projectId: id })}
            rescan={async () => (await rescan()).projects}
            onDone={refresh}
          />
        </>
      ) : null}
    </ScrollView>
  );
}
