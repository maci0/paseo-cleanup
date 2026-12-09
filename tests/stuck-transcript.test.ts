import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listWithoutParentOutcome, transcriptStatus } from "../server/stuck";

test("transcript status looks past large metadata tails and respects the latest decision", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cleanup-transcript-"));
  try {
    const path = join(dir, "transcript.jsonl");
    const completed = JSON.stringify({ type: "assistant", message: { stop_reason: "end_turn", content: "界".repeat(110_000) } });
    const metadata = `${JSON.stringify({ type: "progress", text: "x".repeat(280_000) })}\n`;
    const read = async (file: string) => {
      await writeFile(path, file);
      return transcriptStatus(path, Buffer.byteLength(file));
    };
    expect(await read(`${completed}\n${metadata}`)).toBe("completed");
    expect(await read(`${completed}\n${metadata}{"type":"user","message":{"content":"[Request interrupted by user]"}}`)).toBe("canceled");
    expect(await read(`${completed}\n{"type":"assistant"}\n${metadata}`)).toBeNull();
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
});

test("parent scan matches overlapping IDs and outcomes across chunks", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cleanup-parent-"));
  try {
    const path = join(dir, "parent.jsonl");
    const ids = ["toolu_a", "toolu_ab", "toolu_done", "toolu_missing"];
    const text = "x".repeat(1024 * 1024 - 20) + "<tool-use-id>toolu_done</tool-use-id>\ntoolu_ab";
    await writeFile(path, text);
    const { withoutParentOutcome } = await import("../server/stuck");
    const candidates = ids.map((toolUseId) => ({ toolUseId }));
    expect(await withoutParentOutcome(path, candidates)).toEqual(candidates.slice(0, 2));
    expect(await withoutParentOutcome(path, [{ toolUseId: "done" }, ...candidates])).toEqual([
      { toolUseId: "done" }, ...candidates.slice(0, 2),
    ]);
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
});

test("parent listing refreshes cached results after a write or candidate change", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cleanup-cache-"));
  try {
    const path = join(dir, "parent.jsonl");
    const id = "toolu_before";
    const other = "toolu_after";
    const outcome = `<tool-use-id>${id}</tool-use-id>`;
    await writeFile(path, `${id} ${other} ${"x".repeat(outcome.length)}`);
    expect(await listWithoutParentOutcome(path, [{ toolUseId: id }])).toEqual([{ toolUseId: id }]);
    expect(await listWithoutParentOutcome(path, [{ toolUseId: id, fresh: true }])).toEqual([
      { toolUseId: id, fresh: true },
    ]);
    expect(await listWithoutParentOutcome(path, [{ toolUseId: other }])).toEqual([{ toolUseId: other }]);
    expect(await listWithoutParentOutcome(path, [{ toolUseId: id }])).toEqual([{ toolUseId: id }]);
    await writeFile(path, `${id} ${other} ${outcome}`);
    expect(await listWithoutParentOutcome(path, [{ toolUseId: id }])).toEqual([]);
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
});
