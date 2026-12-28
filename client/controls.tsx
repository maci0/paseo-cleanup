import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";

/** Paseo's page column. */
const CONTENT_MAX_WIDTH = 720;
const ICON_SIZE = 14;

/** Sizes, spacing and colors follow Paseo's own settings rows and buttons. */
export function createStyles({ colors }: PluginScreenProps["theme"], { compact }: PluginScreenProps["layout"]) {
  const row = { flexDirection: "row", alignItems: "center" } as const;
  const padding = compact ? 16 : 24;
  return {
    screen: { flex: 1, backgroundColor: colors.surface0 },
    content: {
      width: "100%",
      maxWidth: CONTENT_MAX_WIDTH + 2 * padding,
      alignSelf: "center",
      padding,
      gap: 24,
    },
    section: { gap: 12 },
    head: { ...row, gap: 12 },
    heading: { ...row, gap: 8 },
    lines: { flex: 1, minWidth: 0, gap: 4 },
    title: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: colors.foreground },
    count: { fontSize: 14, lineHeight: 20, color: colors.foregroundMuted },
    text: { fontSize: 14, lineHeight: 20, color: colors.foreground },
    grow: { flex: 1, minWidth: 0 },
    hint: { fontSize: 12, lineHeight: 17, color: colors.foregroundMuted },
    error: { fontSize: 14, lineHeight: 20, color: colors.statusDanger },
    success: { color: colors.statusSuccess },
    card: {
      overflow: "hidden",
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface1,
    },
    row: { ...row, gap: 12, minHeight: 44, paddingHorizontal: 16, paddingVertical: 10 },
    ruled: { borderTopWidth: 1, borderTopColor: colors.border },
    button: {
      ...row,
      justifyContent: "center",
      gap: 8,
      minHeight: compact ? 44 : 32,
      paddingHorizontal: 16,
      borderRadius: 9999,
      borderWidth: 1,
      borderColor: colors.border,
    },
    buttonLabel: { fontSize: 14, lineHeight: 20, fontWeight: "500", color: colors.foreground },
    faded: { opacity: 0.5 },
  } as const;
}

export type Styles = ReturnType<typeof createStyles>;

export function Button(props: {
  styles: Styles;
  label: string;
  accessibilityLabel?: string;
  icon?: string;
  /** Shows that what the button started goes on, in place of its icon. */
  busy?: boolean;
  disabled?: boolean;
  onPress(): void;
}) {
  const { styles } = props;
  const color = styles.buttonLabel.color;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      disabled={props.disabled}
      style={({ pressed }) => [styles.button, (pressed || props.disabled) && styles.faded]}
      onPress={props.onPress}
    >
      {props.busy ? <ActivityIndicator size={ICON_SIZE} color={color} /> : null}
      {props.icon && !props.busy ? <Icon name={props.icon} size={ICON_SIZE} color={color} /> : null}
      <Text numberOfLines={1} style={styles.buttonLabel}>
        {props.label}
      </Text>
    </Pressable>
  );
}

/** A heading with what the section is about, over one card of rows. */
export function Section(props: {
  styles: Styles;
  title: string;
  count?: number;
  hint: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const { styles, title, count, hint, action } = props;
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <View style={styles.lines}>
          <View style={styles.heading}>
            <Text style={styles.title}>{title}</Text>
            {count ? <Text style={styles.count}>{count}</Text> : null}
          </View>
          <Text style={styles.hint}>{hint}</Text>
        </View>
        {action}
      </View>
      <View style={styles.card}>{props.children}</View>
    </View>
  );
}

/** One row of a card. All but the first have a rule above. */
export function Row(props: { styles: Styles; first?: boolean; children: ReactNode }) {
  const { styles, first = false } = props;
  return <View style={first ? styles.row : [styles.row, styles.ruled]}>{props.children}</View>;
}

/** What went wrong, without the name of the error's class. */
export function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : String(error);
}

export type NoteKind = "done" | "busy" | "error" | "kept" | "info";

const NOTE_ICON = { done: "CircleCheck", error: "CircleAlert", kept: "Lock", info: "Info" } as const;

/** A row that says how things stand, and offers nothing to press. */
export function Note(props: { styles: Styles; first?: boolean; kind: NoteKind; text: string; hint?: string }) {
  const { styles, kind, text, hint } = props;
  const color = kind === "done" ? styles.success.color : kind === "error" ? styles.error.color : styles.hint.color;
  return (
    <Row styles={styles} first={props.first}>
      {kind === "busy" ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <Icon name={NOTE_ICON[kind]} size={ICON_SIZE} color={color} />
      )}
      <View style={styles.lines}>
        <Text style={kind === "error" ? styles.error : styles.text}>{text}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
    </Row>
  );
}
