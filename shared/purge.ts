import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** The agent facts the daemon-side scan needs; the app supplies them from its own connection. */
export const ScanAgentSchema = z.object({
  agentId: z.string(),
  sessionId: z.string(),
  title: z.string().nullable(),
  cwd: z.string().nullable(),
  running: z.boolean(),
});

export type ScanAgent = z.infer<typeof ScanAgentSchema>;

export const StuckSubagentSchema = z.object({
  /** Claude task id: the `agent-<id>.jsonl` stem. */
  taskId: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  /** Milliseconds since the subagent transcript was last written. */
  idleMs: z.number(),
});

export const StuckAgentSchema = ScanAgentSchema.extend({ subagents: z.array(StuckSubagentSchema) });

export type StuckAgent = z.infer<typeof StuckAgentSchema>;

export const listStuckRpc = defineRpc({
  name: "stuck.list",
  input: z.object({ agents: z.array(ScanAgentSchema) }),
  output: z.object({
    agents: z.array(StuckAgentSchema),
    /** Claude agents whose session transcript could not be found. */
    unresolved: z.number(),
  }),
});

export const purgeStuckRpc = defineRpc({
  name: "stuck.purge",
  input: z.object({ agent: ScanAgentSchema, taskIds: z.array(z.string()).min(1) }),
  output: z.object({ purged: z.array(z.string()) }),
});
