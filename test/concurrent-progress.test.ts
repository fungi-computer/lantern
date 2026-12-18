import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Terminal } from "@xterm/headless";
import { expect, it } from "vitest";

it("keeps both concurrent tasks visible in a real terminal", async () => {
  const quote = (value: string) => `'${value.replaceAll("'", "'\"'\"'")}'`;
  const fixture = fileURLToPath(
    new URL("./progress-pty.fixture.ts", import.meta.url),
  );
  const child = spawn(
    "script",
    [
      "-qefc",
      `stty cols 80 rows 24; exec ${quote(process.execPath)} --import tsx ${quote(fixture)}`,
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
  let transcript = "";
  let rendered = Promise.resolve();
  child.stdout.on("data", (chunk: Buffer) => {
    transcript += chunk.toString();
    rendered = rendered.then(
      () =>
        new Promise<void>((done) => {
          terminal.write(chunk, done);
        }),
    );
  });
  let diagnostic = "";
  child.stderr.on("data", (chunk: Buffer) => {
    diagnostic += chunk.toString();
  });
  const waitFor = async (text: string) => {
    const deadline = Date.now() + 10_000;
    while (!transcript.includes(text) && Date.now() < deadline) {
      if (child.exitCode !== null)
        throw new Error(`The PTY fixture stopped: ${diagnostic}`);
      await delay(20);
    }
    expect(transcript, diagnostic).toContain(text);
    await rendered;
  };
  try {
    await waitFor("Tourtois queued");
    child.stdin.write("u");
    await waitFor("Tourtois building");
    const screen = Array.from(
      { length: terminal.buffer.active.length },
      (_, index) => terminal.buffer.active.getLine(index)?.translateToString(),
    ).join("\n");
    // Transcript matching cannot catch one task erasing its sibling's row.
    expect(screen).toContain("Hello uploading");
    expect(screen).toContain("Tourtois building");
  } finally {
    child.stdin.write("q");
    const timer = setTimeout(() => child.kill("SIGTERM"), 3000);
    try {
      await closed;
    } finally {
      clearTimeout(timer);
      terminal.dispose();
    }
  }
}, 20_000);
