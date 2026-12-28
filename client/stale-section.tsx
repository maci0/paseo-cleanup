import { useMutation } from "@tanstack/react-query";
import { Text, View } from "react-native";
import { Button, errorText, Note, Row, Section, type Styles } from "./controls";
import type { KeptWorkspace, StaleItem } from "./stale";

const PAST = { Archive: "Archived", Remove: "Removed" } as const;

interface StaleSectionProps {
  styles: Styles;
  title: string;
  hint: string;
  verb: keyof typeof PAST;
  /** Undefined until the first scan is back. */
  items?: StaleItem[];
  kept?: KeptWorkspace[];
  /** Cleans one item; the section runs them one at a time. */
  clean(id: string): Promise<unknown>;
  /** Rescans before cleaning; an item no longer listed is skipped, so the cached scan never acts. */
  rescan(): Promise<StaleItem[]>;
  onDone(): void;
}

export function StaleSection(props: StaleSectionProps) {
  const { styles, title, hint, verb, items, kept = [], clean, rescan, onDone } = props;
  const labels = new Map(items?.map((item) => [item.id, item.label]));
  const run = useMutation({
    mutationFn: async (ids: string[]) => {
      const current = new Set((await rescan()).map((item) => item.id));
      const failed: string[] = [];
      const skipped = ids.filter((id) => !current.has(id));
      for (const id of ids.filter((id) => current.has(id))) {
        try {
          await clean(id);
        } catch (error) {
          failed.push(`${labels.get(id) ?? id}: ${errorText(error)}`);
        }
      }
      return { done: ids.length - skipped.length - failed.length, skipped: skipped.length, failed };
    },
    onSettled: onDone,
  });
  const count = items?.length ?? 0;
  const cleanAll =
    items && count > 1 ? (
      <Button
        styles={styles}
        label={`${verb} all ${count}`}
        disabled={run.isPending}
        onPress={() => run.mutate(items.map((item) => item.id))}
      />
    ) : null;
  return (
    <Section styles={styles} title={title} count={count} hint={hint} action={cleanAll}>
      {!items ? <Note styles={styles} first kind="busy" text="Scanning" /> : null}
      {items && count === 0 ? <Note styles={styles} first kind="done" text="Nothing stale" /> : null}
      {items?.map((item, index) => (
        <Row key={item.id} styles={styles} first={index === 0}>
          <View style={styles.lines}>
            <Text numberOfLines={1} style={styles.text}>
              {item.label}
            </Text>
            <Text numberOfLines={1} style={styles.hint}>{`${item.reason} · ${item.detail}`}</Text>
          </View>
          <Button
            styles={styles}
            label={verb}
            accessibilityLabel={`${verb} ${item.label}`}
            disabled={run.isPending}
            onPress={() => run.mutate([item.id])}
          />
        </Row>
      ))}
      {kept.map((entry) => (
        <Note key={entry.id} styles={styles} kind="kept" text={entry.label} hint={entry.reason} />
      ))}
      {run.isPending ? <Note styles={styles} kind="busy" text="Working" /> : null}
      {run.error ? <Note styles={styles} kind="error" text={errorText(run.error)} /> : null}
      {run.data && (run.data.done > 0 || run.data.skipped > 0) ? (
        <Note
          styles={styles}
          kind="info"
          text={`${PAST[verb]} ${run.data.done}${run.data.skipped ? `, skipped ${run.data.skipped} (no longer stale)` : ""}`}
        />
      ) : null}
      {run.data?.failed.map((line) => (
        <Note key={line} styles={styles} kind="error" text={line} />
      ))}
    </Section>
  );
}
