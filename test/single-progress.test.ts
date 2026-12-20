import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Terminal } from "@xterm/headless";
import { expect, it } from "vitest";

it.each(["Creating my-oyster", "Starting Oyster"])(
  "shows %s once in a real terminal",
  async (label) => {
    const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
    const fixture = fileURLToPath(
      new URL("./single-progress-pty.fixture.ts", import.meta.url),
    );
    const child = spawn(
      "script",
      [
        "-qefc",
        `stty cols 80 rows 24; exec ${quote(process.execPath)} --import tsx ${quote(fixture)} ${quote(label)}`,
        "/dev/null",
      ],
      {
        stdio: ["pipe", "pipe", "pipe"],
        env: {
          ...process.env,
          CI: undefined,
          NO_COLOR: undefined,
          FORCE_COLOR: "1",
          TERM: "xterm-256color",
        },
      },
    );
    const closed = once(child, "close");
    const terminal = new Terminal({
      cols: 80,
      rows: 24,
      scrollback: 100,
      allowProposedApi: true,
    });
    let rendered = Promise.resolve();
    let transcript = "";
    child.stdout.on("data", (chunk: Buffer) => {
      transcript += chunk.toString();
      rendered = rendered.then(
        () =>
          new Promise<void>((done) => {
            terminal.write(chunk, done);
          }),
      );
    });
    const screen = () =>
      Array.from(
        { length: terminal.buffer.active.length },
        (_, index) =>
          terminal.buffer.active.getLine(index)?.translateToString() ?? "",
      ).join("\n");
    try {
      const deadline = Date.now() + 10000;
      while (!transcript.includes("waiting") && Date.now() < deadline) {
        if (child.exitCode !== null)
          throw new Error("The task fixture stopped before rendering");
        await delay(20);
      }
      expect(transcript).toContain("waiting");
      await rendered;
      const evidence = process.env.LANTERN_PROGRESS_EVIDENCE;
      if (evidence) {
        await mkdir(evidence, { recursive: true });
        const lines = Array.from(
          { length: terminal.buffer.active.length },
          (_, row) => {
            const line = terminal.buffer.active.getLine(row);
            return Array.from({ length: 80 }, (_, column) => {
              const cell = line?.getCell(column);
              return {
                text: cell?.getChars() ?? "",
                bold: cell?.isBold() === 1,
                foreground: cell?.getFgColor() ?? -1,
                mode: cell?.getFgColorMode() ?? 0,
              };
            });
          },
        );
        await writeFile(
          join(
            evidence,
            `${label.replaceAll(" ", "-").toLowerCase()}-${process.env.LANTERN_PROGRESS_PHASE ?? "current"}.json`,
          ),
          JSON.stringify({ columns: 80, lines }),
        );
      }
      expect(screen().split(label)).toHaveLength(2);
      child.stdin.write("q");
      await closed;
      await rendered;
      expect(screen().split(label)).toHaveLength(2);
    } finally {
      if (child.exitCode === null) child.stdin.write("q");
      const timer = setTimeout(() => child.kill("SIGTERM"), 3000);
      try {
        await closed;
      } finally {
        clearTimeout(timer);
        terminal.dispose();
      }
    }
  },
  20000,
);
