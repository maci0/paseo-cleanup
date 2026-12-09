import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Text } from "react-native";
import { StuckScreen } from "./client/stuck-screen";
import { useStuckSubagents } from "./client/stuck-query";

function StuckItem({ currentScreen, openScreen, theme }: PluginSidebarItemProps) {
  const stuck = useStuckSubagents();
  const count = stuck.data?.agents.reduce((total, agent) => total + agent.subagents.length, 0) ?? 0;
  return (
    <SidebarRow
      icon="Eraser"
      active={currentScreen?.screenId === "stuck"}
      onPress={() => openScreen({ screenId: "stuck" })}
      trailing={
        count > 0 ? (
          <Text
            accessibilityLabel={`${count} stuck subagents`}
            style={{ color: theme.colors.foregroundMuted, fontVariant: ["tabular-nums"] }}
          >
            {count}
          </Text>
        ) : undefined
      }
    />
  );
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "stuck", title: "Cleanup", Component: StuckScreen });
  client.addSidebarHeaderItem({ id: "stuck", title: "Cleanup", Component: StuckItem });
  return () => {};
}
