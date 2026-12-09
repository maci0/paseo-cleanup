import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useMutation } from "@tanstack/react-query";
import { useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import type { KeptWorkspace, StaleItem } from "./stale";

interface StaleSectionProps {
  theme: PluginScreenProps["theme"];
  title: string;
  verb: string;
  items: StaleItem[];
  kept?: KeptWorkspace[];
  /** Cleans one item; the section runs them one at a time. */
  clean(id: string): Promise<unknown>;
  /** Rescans before cleaning; an item no longer listed is skipped, so the cached scan never acts. */
  rescan(): Promise<StaleItem[]>;
  onDone(): void;
}

export function StaleSection({ theme, title, verb, items, kept = [], clean, rescan, onDone }: StaleSectionProps) {
  const run = useMutation({
    mutationFn: async (ids: string[]) => {
      const current = new Set((await rescan()).map((item) => item.id));
      const failed: string[] = [];
      const skipped = ids.filter((id) => !current.has(id));
      for (const id of ids.filter((id) => current.has(id))) {
        try {
          await clean(id);
        } catch (error) {
          failed.push(`${id}: ${String(error)}`);
        }
      }
      return { done: ids.length - skipped.length - failed.length, skipped: skipped.length, failed };
    },
    onSettled: onDone,
  });
  const styles = useMemo(
    () => ({
      card: {
        padding: 12,
        gap: 6,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
      },
      title: { color: theme.colors.foreground, fontWeight: "600" as const },
      text: { color: theme.colors.foreground },
      muted: { color: theme.colors.foregroundMuted },
      error: { color: theme.colors.statusDanger },
      item: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 },
      itemText: { flex: 1, gap: 2 },
      button: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, backgroundColor: theme.colors.accent },
      buttonText: { color: theme.colors.accentForeground },
      quiet: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, backgroundColor: theme.colors.surface2 },
    }),
    [theme],
  );
  return (
    <View style={styles.card}>
      <View style={styles.item}>
        <Text style={[styles.title, { flex: 1 }]}>{`${title} (${items.length})`}</Text>
        {items.length > 1 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${verb} all ${items.length}`}
            disabled={run.isPending}
            style={styles.button}
            onPress={() => run.mutate(items.map((item) => item.id))}
          >
            <Text style={styles.buttonText}>{`${verb} all ${items.length}`}</Text>
          </Pressable>
        ) : null}
      </View>
      {items.length === 0 ? <Text style={styles.muted}>Nothing stale.</Text> : null}
      {items.map((item) => (
        <View key={item.id} style={styles.item}>
          <View style={styles.itemText}>
            <Text style={styles.text}>{item.label}</Text>
            <Text style={styles.muted}>{`${item.reason} · ${item.detail}`}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${verb} ${item.label}`}
            disabled={run.isPending}
            style={styles.quiet}
            onPress={() => run.mutate([item.id])}
          >
            <Text style={styles.text}>{verb}</Text>
          </Pressable>
        </View>
      ))}
      {kept.map((entry) => (
        <Text key={entry.id} style={styles.muted}>{`${entry.label}: ${entry.reason}`}</Text>
      ))}
      {run.isPending ? <Text style={styles.muted}>Working…</Text> : null}
      {run.data ? (
        <Text style={styles.text}>
          {`${verb}: ${run.data.done} done, ${run.data.skipped} skipped as no longer stale.`}
        </Text>
      ) : null}
      {run.data?.failed.map((line) => (
        <Text key={line} style={styles.error}>
          {line}
        </Text>
      ))}
    </View>
  );
}
