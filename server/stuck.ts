import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, open, readdir, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ScanAgent, StuckAgent } from "../shared/purge";

/**
 * A subagent counts as stuck only after its transcript has been silent this long. A live subagent
 * running one long shell command writes nothing meanwhile, so this stays well above a build.
 */
const STALE_AFTER_MS = 60 * 60 * 1000;
/** Bytes read from the end of a subagent transcript to find its last turn. */
const TAIL_BYTES = 256 * 1024;
/** The text Claude Code records for an interrupted turn; Paseo replays it as a canceled subagent. */
const INTERRUPT_PLACEHOLDER = "[Request interrupted by user]";
const INTERRUPT_PATTERN = /^\[Request interrupted by user(?:[^\]]*)\]$/;

type ChildStatus = "completed" | "canceled" | null;

interface Candidate {
  taskId: string;
  toolUseId: string;
  title: string;
  description: string | null;
  idleMs: number;
}

/** Distinct `projects` directories of the Claude config homes the daemon may launch under. */
async function projectDirs(): Promise<string[]> {
  const roots = new Set<string>();
  if (process.env.CLAUDE_CONFIG_DIR) roots.add(process.env.CLAUDE_CONFIG_DIR);
  roots.add(join(homedir(), ".claude"));
  // Paseo profile homes (one CLAUDE_CONFIG_DIR per account profile); often links to ~/.claude.
  const profiles = join(homedir(), ".paseo", "zerosub", "homes");
  if (existsSync(profiles)) {
    for (const name of await readdir(profiles)) roots.add(join(profiles, name));
  }
  const dirs = new Set<string>();
  for (const root of roots) {
    const projects = join(root, "projects");
    if (existsSync(projects)) dirs.add(await realpath(projects));
  }
  return [...dirs];
}

/** Claude names a project directory after its cwd with every non-alphanumeric byte as `-`. */
function projectSlug(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, "-");
}

/** Resolves session files: direct by cwd slug, then one lazily built index of every project. */
class SessionFinder {
  private index: Map<string, string> | null = null;
  constructor(private readonly dirs: string[]) {}

  async find(sessionId: string, cwd: string | null): Promise<string | null> {
    if (cwd) {
      for (const dir of this.dirs) {
        const file = join(dir, projectSlug(cwd), `${sessionId}.jsonl`);
        if (existsSync(file)) return file;
      }
    }
    if (!this.index) {
      this.index = new Map();
      for (const dir of this.dirs) {
        for (const slug of await readdir(dir)) {
          let names: string[];
          try {
            names = await readdir(join(dir, slug));
          } catch {
            continue; // a stray file beside the project directories
          }
          for (const name of names) {
            if (name.endsWith(".jsonl")) this.index.set(name.slice(0, -6), join(dir, slug, name));
          }
        }
      }
    }
    return this.index.get(sessionId) ?? null;
  }
}

function userTexts(entry: { message?: { content?: unknown } }): string[] {
  const content = entry.message?.content;
  if (typeof content === "string") return [content];
  if (!Array.isArray(content)) return [];
  return content.flatMap((block) =>
    block && typeof block === "object" && typeof (block as { text?: unknown }).text === "string"
      ? [(block as { text: string }).text]
      : [],
  );
}

/** The latest assistant or user-text entry determines the child's outcome. */
function childStatus(line: string): { status: ChildStatus } | undefined {
  let entry: { type?: string; message?: { stop_reason?: string; content?: unknown } } | null;
  try {
    entry = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (entry?.type === "assistant") {
    return { status: entry.message?.stop_reason === "end_turn" ? "completed" : null };
  }
  if (entry?.type === "user") {
    const texts = userTexts(entry);
    if (texts.length) {
      return { status: texts.some((text) => INTERRUPT_PATTERN.test(text.trim())) ? "canceled" : null };
    }
  }
  return undefined;
}

async function readTail(file: string, size: number): Promise<string> {
  const handle = await open(file, "r");
  try {
    const start = Math.max(0, size - TAIL_BYTES);
    const buffer = Buffer.alloc(size - start);
    await handle.read(buffer, 0, buffer.length, start);
    return buffer.toString("utf8");
  } finally {
    await handle.close();
  }
}

export async function transcriptStatus(file: string, size: number): Promise<ChildStatus> {
  const handle = await open(file, "r");
  let remainder: Buffer[] = [];
  try {
    for (let end = size; end > 0; ) {
      const start = Math.max(0, end - TAIL_BYTES);
      const buffer = Buffer.allocUnsafe(end - start);
      let length = 0;
      while (length < buffer.length) {
        const { bytesRead } = await handle.read(buffer, length, buffer.length - length, start + length);
        if (!bytesRead) break;
        length += bytesRead;
      }
      let lineEnd = length;
      for (let i = length - 1; i >= 0; i--) {
        if (buffer[i] !== 10) continue;
        const head = buffer.subarray(i + 1, lineEnd);
        const line = remainder.length ? Buffer.concat([...remainder, head].reverse()) : head;
        remainder = [];
        const outcome = childStatus(line.toString("utf8"));
        if (outcome) return outcome.status;
        lineEnd = i;
      }
      if (lineEnd) remainder.push(buffer.subarray(0, lineEnd));
      end = start;
    }
    return childStatus(Buffer.concat(remainder.reverse()).toString("utf8"))?.status ?? null;
  } finally {
    await handle.close();
  }
}

/** Subagents of one session with no outcome of their own and no recent write. */
async function staleUnfinished(sessionFile: string, now: number): Promise<Candidate[]> {
  const dir = sessionFile.slice(0, -".jsonl".length) + "/subagents";
  if (!existsSync(dir)) return [];
  const out: Candidate[] = [];
  for (const name of await readdir(dir)) {
    const match = /^agent-(.+)\.meta\.json$/.exec(name);
    if (!match) continue;
    const transcript = join(dir, `agent-${match[1]}.jsonl`);
    let info;
    try {
      info = await stat(transcript);
    } catch {
      continue;
    }
    const idleMs = now - info.mtimeMs;
    if (idleMs < STALE_AFTER_MS) continue;
    let meta: { toolUseId?: string; agentType?: string; description?: string };
    try {
      meta = JSON.parse(await readFile(join(dir, name), "utf8"));
    } catch {
      continue; // without a tool_use id Paseo never declared this child
    }
    const toolUseId = meta.toolUseId?.trim();
    if (!toolUseId) continue;
    if ((await transcriptStatus(transcript, info.size)) !== null) continue;
    out.push({
      taskId: match[1],
      toolUseId,
      title: meta.description ?? meta.agentType ?? match[1],
      description: meta.agentType ?? null,
      idleMs,
    });
  }
  return out;
}

/**
 * Keeps candidates the parent declared (its Task tool_use id appears) and recorded no outcome for
 * (no task notification carries that tool_use id). Read only when candidates exist.
 */
export async function withoutParentOutcome<T extends { toolUseId: string }>(
  sessionFile: string,
  candidates: T[],
): Promise<T[]> {
  if (candidates.length === 0) return [];
  const prefix = Buffer.from("toolu_");
  const openTag = Buffer.from("<tool-use-id>");
  const closeTag = Buffer.from("</tool-use-id>");
  const sought = new Set(candidates.map(({ toolUseId }) => toolUseId));
  if ([...sought].some((id) => !/^toolu_[a-zA-Z0-9_-]{0,122}$/.test(id))) {
    // Older providers may use other IDs. Preserve literal matching for those transcripts.
    const parent = await readFile(sessionFile, "utf8");
    return candidates.filter(({ toolUseId }) =>
      parent.includes(toolUseId) && !parent.includes(`${openTag}${toolUseId}${closeTag}`),
    );
  }

  const lengths = new Set<number>();
  let longest = 0;
  for (const id of sought) {
    lengths.add(id.length);
    longest = Math.max(longest, id.length);
  }
  const overlap = longest + openTag.length + closeTag.length - 1;
  const declared = new Set<string>();
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  const handle = await open(sessionFile, "r");
  let carried = 0;
  try {
    while (true) {
      const { bytesRead } = await handle.read(buffer, carried, buffer.length - carried, null);
      if (!bytesRead) break;
      const length = carried + bytesRead;
      const bytes = buffer.subarray(0, length);
      for (let at = bytes.indexOf(prefix); at !== -1; at = bytes.indexOf(prefix, at + 1)) {
        for (const idLength of lengths) {
          const end = at + idLength;
          if (end > length) continue;
          const id = bytes.toString("latin1", at, end);
          if (!sought.has(id)) continue;
          if (
            at >= openTag.length &&
            bytes.subarray(at - openTag.length, at).equals(openTag) &&
            bytes.subarray(end, end + closeTag.length).equals(closeTag)
          ) {
            sought.delete(id);
            declared.delete(id);
            if (sought.size === 0) return [];
          } else {
            declared.add(id);
          }
        }
      }
      carried = Math.min(length, overlap);
      buffer.copyWithin(0, length - carried, length);
    }
  } finally {
    await handle.close();
  }
  return candidates.filter(({ toolUseId }) => declared.has(toolUseId));
}

const PARENT_CACHE_LIMIT = 32;
const PARENT_CACHE_MAX_CANDIDATES = 8192;
const parentScans = new Map<string, {
  revision: string;
  ids: string[];
  unresolved: Set<string>;
}>();

async function transcriptRevision(file: string): Promise<string> {
  const info = await stat(file, { bigint: true });
  return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
}

/** The listing polls unchanged sessions. Purge uses withoutParentOutcome directly. */
export async function listWithoutParentOutcome<T extends { toolUseId: string }>(
  file: string,
  candidates: T[],
): Promise<T[]> {
  if (candidates.length === 0 || candidates.length > PARENT_CACHE_MAX_CANDIDATES) {
    return withoutParentOutcome(file, candidates);
  }
  const revision = await transcriptRevision(file);
  const cached = parentScans.get(file);
  parentScans.delete(file);
  if (
    cached?.revision === revision &&
    cached.ids.length === candidates.length &&
    candidates.every(({ toolUseId }, index) => toolUseId === cached.ids[index])
  ) {
    parentScans.set(file, cached);
    return candidates.filter(({ toolUseId }) => cached.unresolved.has(toolUseId));
  }

  const result = await withoutParentOutcome(file, candidates);
  if (revision === await transcriptRevision(file).catch(() => null)) {
    parentScans.set(file, {
      revision,
      ids: candidates.map(({ toolUseId }) => toolUseId),
      unresolved: new Set(result.map(({ toolUseId }) => toolUseId)),
    });
    if (parentScans.size > PARENT_CACHE_LIMIT) {
      const oldest = parentScans.keys().next();
      if (!oldest.done) parentScans.delete(oldest.value);
    }
  }
  return result;
}

export async function listStuck(agents: ScanAgent[]): Promise<{ agents: StuckAgent[]; unresolved: number }> {
  const finder = new SessionFinder(await projectDirs());
  const now = Date.now();
  const stuckAgents: StuckAgent[] = [];
  let unresolved = 0;
  for (const agent of agents) {
    const sessionFile = await finder.find(agent.sessionId, agent.cwd);
    if (!sessionFile) {
      unresolved += 1;
      continue;
    }
    const stuck = await listWithoutParentOutcome(sessionFile, await staleUnfinished(sessionFile, now));
    if (stuck.length === 0) continue;
    stuckAgents.push({
      ...agent,
      subagents: stuck.map(({ taskId, title, description, idleMs }) => ({ taskId, title, description, idleMs })),
    });
  }
  return { agents: stuckAgents, unresolved };
}

/** Appends Claude's interrupt record to each still-stuck subagent transcript of one agent. */
export async function purgeStuck(agent: ScanAgent, taskIds: string[]): Promise<{ purged: string[] }> {
  const sessionFile = await new SessionFinder(await projectDirs()).find(agent.sessionId, agent.cwd);
  if (!sessionFile) return { purged: [] };
  // Re-check on the daemon: only subagents that are still stuck now are written.
  const stuck = await withoutParentOutcome(sessionFile, await staleUnfinished(sessionFile, Date.now()));
  const allowed = new Set(stuck.map((candidate) => candidate.taskId));
  const dir = sessionFile.slice(0, -".jsonl".length) + "/subagents";
  const purged: string[] = [];
  for (const taskId of taskIds) {
    if (!allowed.has(taskId)) continue;
    const transcript = join(dir, `agent-${taskId}.jsonl`);
    const info = await stat(transcript);
    const tailLines = (await readTail(transcript, info.size)).split("\n").filter(Boolean);
    let last: Record<string, unknown> = {};
    try {
      last = JSON.parse(tailLines[tailLines.length - 1] ?? "{}");
    } catch {
      // A torn last line leaves the record without a parent link; replay does not need one.
    }
    const record = {
      parentUuid: last.uuid ?? null,
      isSidechain: true,
      agentId: taskId,
      type: "user",
      message: { role: "user", content: [{ type: "text", text: INTERRUPT_PLACEHOLDER }] },
      uuid: randomUUID(),
      timestamp: new Date().toISOString(),
      userType: last.userType ?? "external",
      cwd: last.cwd ?? null,
      sessionId: last.sessionId ?? agent.sessionId,
      version: last.version ?? null,
    };
    await appendFile(transcript, `${JSON.stringify(record)}\n`);
    purged.push(taskId);
  }
  return { purged };
}
