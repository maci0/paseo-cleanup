import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** Which of the given directories no longer exist on the daemon machine. */
export const missingPathsRpc = defineRpc({
  name: "cleanup.missing_paths",
  input: z.object({ paths: z.array(z.string()) }),
  output: z.object({ missing: z.array(z.string()) }),
});

/** Removes a project registration. The client only sends projects with no active workspaces. */
export const deleteProjectRpc = defineRpc({
  name: "cleanup.delete_project",
  input: z.object({ projectId: z.string() }),
  output: z.object({}),
});
