import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { usePaseo, useRpc } from "@getpaseo/plugin/client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Fragment, useMemo } from "react";
import { ScrollView, Text, View } from "react-native";
import { deleteProjectRpc } from "../shared/cleanup";
import { purgeStuckRpc, type StuckAgent } from "../shared/purge";
import { Button, createStyles, errorText, Note, Row, Section } from "./controls";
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
  const scan = useMutation({ mutationFn: () => Promise.all([stuck.refetch(), stale.refetch()]) });
  const reload = useMutation({
    mutationFn: (agentId: string) => paseo.agents.ref(agentId).reload(),
    onSettled: refresh,
  });

  const styles = useMemo(() => createStyles(theme, layout), [theme, layout]);

  const busy = purge.isPending || reload.isPending;

  const agents = stuck.data?.agents ?? [];
  const count = agents.reduce((total, agent) => total + agent.subagents.length, 0);
  const unresolved = stuck.data?.unresolved ?? 0;
  const errors = [stuck.error, purge.error, reload.error].filter((error) => error !== null);

  const renderAgent = (agent: StuckAgent, index: number) => {
    const place = [agent.cwd, agent.running ? "running, a reload interrupts its turn" : null];
    return (
      <Fragment key={agent.agentId}>
        <Row styles={styles} first={index === 0}>
          <View style={styles.lines}>
            <Text numberOfLines={1} style={styles.title}>
              {agent.title ?? agent.agentId}
            </Text>
            <Text numberOfLines={1} style={styles.hint}>
              {place.filter(Boolean).join(" · ")}
            </Text>
          </View>
          {agent.running ? (
            <Button
              styles={styles}
              label="Reload agent"
              accessibilityLabel="Reload agent now, interrupting its running turn"
              disabled={busy}
              onPress={() => reload.mutate(agent.agentId)}
            />
          ) : null}
          <Button
            styles={styles}
            label={`Purge ${agent.subagents.length}`}
            accessibilityLabel={`Purge ${agent.subagents.length} stuck subagents`}
            disabled={busy}
            onPress={() => purge.mutate(agent)}
          />
        </Row>
        {agent.subagents.map((sub) => (
          <Row key={sub.taskId} styles={styles}>
            <Icon name="Bot" size={14} color={theme.colors.foregroundMuted} />
            <Text numberOfLines={1} style={[styles.text, styles.grow]}>
              {sub.title}
            </Text>
            <Text style={styles.hint}>{`${sub.taskId} · silent ${formatIdle(sub.idleMs)}`}</Text>
          </Row>
        ))}
      </Fragment>
    );
  };

  const purgeNote = purge.data
    ? purge.data.reloaded
      ? `Purged ${purge.data.purged} and reloaded the agent`
      : `Purged ${purge.data.purged}. The agent is running, so the track updates at its next reload.`
    : null;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Section
        styles={styles}
        title="Stuck subagents"
        count={count}
        hint="No outcome in their transcript and silent for over an hour. Purging marks them as interrupted, and Paseo then shows them as canceled."
        action={
          <Button
            styles={styles}
            icon="RefreshCw"
            label="Rescan"
            busy={scan.isPending}
            disabled={busy || scan.isPending}
            onPress={() => scan.mutate()}
          />
        }
      >
        {stuck.isPending ? <Note styles={styles} first kind="busy" text="Scanning" /> : null}
        {stuck.data && agents.length === 0 ? (
          <Note styles={styles} first kind="done" text="No stuck subagents" />
        ) : null}
        {agents.map(renderAgent)}
        {errors.map((error) => (
          <Note key={String(error)} styles={styles} first={!stuck.data} kind="error" text={errorText(error)} />
        ))}
        {purgeNote ? <Note styles={styles} kind="info" text={purgeNote} /> : null}
        {unresolved > 0 ? (
          <Note styles={styles} kind="info" text={`${unresolved} Claude agents had no session transcript to scan`} />
        ) : null}
      </Section>
      {stale.error ? (
        <View style={styles.card}>
          <Note styles={styles} first kind="error" text={errorText(stale.error)} />
        </View>
      ) : null}
      {stale.data || stale.isPending ? (
        <>
          <StaleSection
            styles={styles}
            title="Stale agents"
            hint="Not used for 7 days. An archived agent stays in history."
            verb="Archive"
            items={stale.data?.agents}
            clean={(id) => paseo.agents.ref(id).archive()}
            rescan={async () => (await rescan()).agents}
            onDone={refresh}
          />
          <StaleSection
            styles={styles}
            title="Stale workspaces"
            hint="Not used for 7 days. A worktree with uncommitted or unmerged work is never offered."
            verb="Archive"
            items={stale.data?.workspaces}
            kept={stale.data?.keptWorkspaces}
            clean={(id) => paseo.workspaces.archive(id)}
            rescan={async () => (await rescan()).workspaces}
            onDone={refresh}
          />
          <StaleSection
            styles={styles}
            title="Stale projects"
            hint="No workspaces left. Removing a project keeps its folder."
            verb="Remove"
            items={stale.data?.projects}
            clean={(id) => deleteProject({ projectId: id })}
            rescan={async () => (await rescan()).projects}
            onDone={refresh}
          />
        </>
      ) : null}
    </ScrollView>
  );
}
