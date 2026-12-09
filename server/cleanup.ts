import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { execCommand } from "@getpaseo/plugin/server";

export function missingPaths(paths: string[]): { missing: string[] } {
  return { missing: paths.filter((path) => !existsSync(path)) };
}

/**
 * Plugin subprocesses run under Paseo's own runtime binary; its CLI ships beside it in
 * `resources/bin`. The plugin API exposes no project removal, so this is the daemon's own command.
 */
function paseoCli(): string {
  const bundled = join(dirname(process.execPath), "resources", "bin", "paseo");
  return existsSync(bundled) ? bundled : "paseo";
}

/** Bounds a CLI call so a wedged daemon request fails the action instead of hanging it. */
const CLI_TIMEOUT_MS = 60_000;

export async function deleteProject(projectId: string): Promise<Record<string, never>> {
  // Rejects with the CLI's stderr on a non-zero exit or timeout.
  await execCommand(paseoCli(), ["project", "delete", projectId, "--json"], { timeout: CLI_TIMEOUT_MS });
  return {};
}
