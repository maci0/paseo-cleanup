import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transcriptStatus } from "../server/stuck";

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
