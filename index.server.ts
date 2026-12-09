import type { PluginServerContext } from "@getpaseo/plugin/server";
import { deleteProject, missingPaths } from "./server/cleanup";
import { listStuck, purgeStuck } from "./server/stuck";
import { deleteProjectRpc, missingPathsRpc } from "./shared/cleanup";
import { listStuckRpc, purgeStuckRpc } from "./shared/purge";

export default function contribute(server: PluginServerContext) {
  server.handle(listStuckRpc, ({ agents }) => listStuck(agents));
  server.handle(purgeStuckRpc, ({ agent, taskIds }) => purgeStuck(agent, taskIds));
  server.handle(missingPathsRpc, ({ paths }) => missingPaths(paths));
  server.handle(deleteProjectRpc, ({ projectId }) => deleteProject(projectId));
  return () => {};
}
