import { stripVTControlCharacters } from "node:util";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cli, isCancel } from "../src/index.js";
import { renderBanner } from "../src/banner.js";

describe("family terminal presentation", () => {
  it("uses a one-line Fungi label at the sixty-column boundary", () => {
    const banner = renderBanner({
      brand: "fungi",
      columns: 60,
      interactive: true,
      noColor: false,
    });
    expect(banner).toBe(`\u001b[38;2;249;130;132mfungi\u001b[0m\n`);
    expect(banner).not.toContain(",d8888b");
    const narrow = renderBanner({
      brand: "vishnu",
      columns: 59,
      interactive: true,
      noColor: false,
    });
    expect(narrow).toBe("vishnu\n");
  });

  it("uses one plain label for every brand, width and terminal mode", () => {
    for (const [brand, label] of [
      ["fungi", "fungi"],
      ["vishnu", "vishnu"],
      ["computer", "Fungi Computer"],
    ] as const) {
      for (const columns of [40, 59, 60, 120]) {
        for (const interactive of [false, true]) {
          for (const noColor of [false, true]) {
            const banner = renderBanner({
              brand,
              columns,
              interactive,
              noColor,
            });
            expect(stripVTControlCharacters(banner)).toBe(`${label}\n`);
          }
        }
      }
    }
  });

  it("retains the Vishnu tint on its one-line label", () => {
    expect(
      renderBanner({
        brand: "vishnu",
        columns: 60,
        interactive: true,
        noColor: false,
      }),
    ).toBe("\u001b[38;2;137;180;250mvishnu\u001b[0m\n");
  });

  it("uses plain names for pipes and NO_COLOR, and CRLF for raw PTYs", () => {
    for (const brand of ["fungi", "vishnu"] as const) {
      expect(
        renderBanner({
          brand,
          columns: 80,
          interactive: false,
          noColor: false,
        }),
      ).toBe(`${brand}\n`);
      expect(
        renderBanner({ brand, columns: 80, interactive: true, noColor: true }),
      ).toBe(`${brand}\n`);
      const raw = renderBanner({
        brand,
        columns: 80,
        interactive: true,
        noColor: false,
        rawPty: true,
      });
      expect(raw.replaceAll("\r\n", "")).not.toContain("\n");
      expect(raw).not.toContain("\r\r\n");
    }
  });

  it("does not consume piped credentials or silently accept confirmations", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    input.end("do-not-consume\n");
    const cli = new Cli({ brand: "fungi", input, output });
    expect(() => cli.password({ message: "Key" })).toThrow("needs a terminal");
    expect(() => cli.search({ message: "Choose", choices: [] })).toThrow(
      "needs a terminal",
    );
    await expect(
      cli.confirm({ message: "Replace?", initialValue: true }),
    ).resolves.toBe(false);
    expect(input.readableLength).toBeGreaterThan(0);
  });

  it("reports a failed task and checklist without escapes or error secrets", async () => {
    const output = new PassThrough();
    let transcript = "";
    output.on("data", (chunk: Buffer) => {
      transcript += chunk.toString();
    });
    const cli = new Cli({ brand: "vishnu", output, interactive: false });
    await expect(
      cli.task("Build", () => Promise.reject(new Error("private payload"))),
    ).rejects.toThrow("private payload");
    cli.checklist()("kernel", false, "download required");
    expect(transcript).toBe("Build\nFAIL kernel: download required\n");
  });
  it("keeps a URL on one framed line, with the bar but no status symbol", () => {
    const output = new PassThrough();
    let transcript = "";
    output.on("data", (chunk: Buffer) => {
      transcript += chunk.toString();
    });
    const cli = new Cli({
      brand: "fungi",
      output,
      interactive: true,
    });
    const url =
      "https://auth.openai.com/api/accounts/authorize?very=long&token=abc";
    cli.info("Sign in to OpenAI\nOpen sign-in page");
    cli.literal(url);
    cli.info("Waiting for the browser…");
    const lines = transcript.split("\n");
    // One line: the frame bar, then the whole URL; no "●" status symbol.
    expect(lines.filter((line) => line.includes(url))).toHaveLength(1);
    expect(lines.find((line) => line.includes(url))?.endsWith(url)).toBe(true);
    expect(transcript).toContain(`│  ${url}`);
    expect(transcript).not.toContain(`● ${url}`);
  });

  it("wraps a link label in an OSC 8 hyperlink only when the terminal can show it", () => {
    vi.stubEnv("NO_COLOR", undefined);
    vi.stubEnv("TERM", "xterm-256color");
    const interactive = new Cli({
      brand: "fungi",
      output: new PassThrough(),
      interactive: true,
    });
    const wrapped = interactive.link(
      "Open sign-in page",
      "https://example.com/a",
    );
    expect(wrapped).toBe(
      "\u001B]8;;https://example.com/a\u0007Open sign-in page\u001B]8;;\u0007",
    );
    const piped = new Cli({
      brand: "fungi",
      output: new PassThrough(),
      interactive: false,
    });
    expect(piped.link("Open sign-in page", "https://example.com/a")).toBe(
      "Open sign-in page",
    );
    process.env.NO_COLOR = "1";
    try {
      const noColor = new Cli({
        brand: "fungi",
        output: new PassThrough(),
        interactive: true,
      });
      expect(noColor.link("Open sign-in page", "https://example.com/a")).toBe(
        "Open sign-in page",
      );
    } finally {
      delete process.env.NO_COLOR;
    }
  });

  it("reports changed progress once in a plain transcript", async () => {
    const output = new PassThrough();
    let transcript = "";
    output.on("data", (chunk: Buffer) => {
      transcript += chunk.toString();
    });
    const cli = new Cli({ brand: "fungi", output, interactive: false });
    await cli.task("Starting cedar", (update) => {
      update("cedar: queued #2");
      update("cedar: queued #2");
      update("cedar: queued #1");
      update("cedar: running");
      return Promise.resolve();
    });
    expect(transcript).toBe(
      "Starting cedar\ncedar: queued #2\ncedar: queued #1\ncedar: running\n",
    );
  });
  it("leaves command cancellation and terminal input with the caller", async () => {
    vi.stubEnv("NO_COLOR", undefined);
    vi.stubEnv("TERM", "xterm-256color");
    try {
      const cli = new Cli({
        brand: "fungi",
        input: new PassThrough(),
        output: new PassThrough(),
        interactive: true,
      });
      const signals = ["SIGINT", "SIGTERM", "exit"] as const;
      const listeners = signals.map((signal) => process.listenerCount(signal));
      const keypressListeners = process.stdin.listenerCount("keypress");
      await cli.task("Preparing an owned resource", () => {
        expect(signals.map((signal) => process.listenerCount(signal))).toEqual(
          listeners,
        );
        expect(process.stdin.listenerCount("keypress")).toBe(keypressListeners);
        return Promise.resolve();
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it("keeps progress usable when a terminal reports no columns", async () => {
    const output = new PassThrough();
    let transcript = "";
    output.on("data", (chunk: Buffer) => {
      transcript += chunk.toString();
    });
    const cli = new Cli({
      brand: "fungi",
      output,
      interactive: true,
      columns: 0,
    });
    await cli.task("Preparing", (update) => {
      update("Prepared");
      return Promise.resolve();
    });
    expect(transcript).toContain("Preparing");
    expect(transcript).toContain("Prepared");
  });
  it("prints notes, warnings and problems as plain labelled lines when piped", () => {
    const output = new PassThrough();
    let transcript = "";
    output.on("data", (chunk: Buffer) => {
      transcript += chunk.toString();
    });
    const cli = new Cli({ brand: "fungi", output, interactive: false });
    cli.note("Oyster is running", [
      "Open: http://127.0.0.1:8787",
      "Ctrl-C stops",
    ]);
    cli.warn("No desktop", "Run it again when online.");
    cli.problem("Port busy", "Try --port 8788.");
    expect(transcript).toBe(
      "Oyster is running\n  Open: http://127.0.0.1:8787\n  Ctrl-C stops\n" +
        "warning: No desktop\n  next: Run it again when online.\n" +
        "error: Port busy\n  next: Try --port 8788.\n",
    );
  });

  it("frames notes and problems in a terminal", () => {
    const output = new PassThrough();
    let transcript = "";
    output.on("data", (chunk: Buffer) => {
      transcript += chunk.toString();
    });
    const cli = new Cli({ brand: "fungi", output, interactive: true });
    cli.note("Oyster is running", ["Open: http://127.0.0.1:8787"]);
    cli.problem("Port busy", "Try --port 8788.");
    expect(transcript).toContain("Oyster is running");
    expect(transcript).toContain("http://127.0.0.1:8787");
    expect(transcript).toContain("Port busy");
    expect(transcript).toContain("Next step");
    expect(transcript).toContain("Try --port 8788.");
  });
});

for (const [keyName, key] of [
  ["Esc", "\u001b"],
  ["Ctrl-C", "\u0003"],
] as const) {
  it.each(["select", "password"] as const)(
    `${keyName} leaves no cancelled answer row for %s`,
    async (kind) => {
      const input = new PassThrough(),
        output = new PassThrough();
      let text = "",
        sent = false;
      output.on("data", (chunk: Buffer) => {
        const rendered = chunk.toString();
        text += rendered;
        if (!sent && rendered.includes("Choose a value")) {
          sent = true;
          queueMicrotask(() => input.write(key));
        }
      });
      const cli = new Cli({ brand: "fungi", input, output, interactive: true });
      const answer = await (kind === "select"
        ? cli.select({
            message: "Choose a value",
            options: [{ value: "first", label: "First" }],
          })
        : cli.password({ message: "Choose a value" }));
      expect(isCancel(answer)).toBe(true);
      expect(stripVTControlCharacters(text)).not.toContain("Cancelled");
      expect(stripVTControlCharacters(text)).not.toContain("■  Choose a value");
    },
  );
}

it("password rendering keeps the value masked and explains Back", async () => {
  const input = new PassThrough(),
    output = new PassThrough();
  let text = "",
    sent = false;
  output.on("data", (chunk: Buffer) => {
    const rendered = chunk.toString();
    text += rendered;
    if (!sent && rendered.includes("Enter a secret")) {
      sent = true;
      queueMicrotask(() => input.write("synthetic-secret-value\r"));
    }
  });
  const cli = new Cli({ brand: "fungi", input, output, interactive: true });
  expect(await cli.password({ message: "Enter a secret" })).toBe(
    "synthetic-secret-value",
  );
  expect(text).not.toContain("synthetic-secret-value");
  expect(text).toContain("Esc to go back");
});

afterEach(() => {
  vi.unstubAllEnvs();
});
it("uses one-line labels at every terminal size, with no ASCII art", () => {
  for (const brand of ["fungi", "vishnu", "computer"] as const)
    for (const columns of [40, 60, 120])
      for (const interactive of [false, true]) {
        const banner = renderBanner({
          brand,
          columns,
          interactive,
          noColor: true,
        });
        expect(banner).toBe(
          `${brand === "computer" ? "Fungi Computer" : brand}\n`,
        );
        const colored = renderBanner({
          brand,
          columns,
          interactive,
          noColor: false,
        });
        expect(colored.split("\n")).toHaveLength(2);
      }
});

it("keeps the setup label on one line at the sixty-column boundary", () => {
  for (const [brand, columns] of [
    ["fungi", 60],
    ["vishnu", 59],
  ] as const) {
    const banner = renderBanner({
      brand,
      columns,
      interactive: true,
      noColor: false,
    });
    expect(stripVTControlCharacters(banner)).toBe(`${brand}\n`);
    expect(banner).not.toContain(",d8888b");
  }
});

it("ends raw PTY labels with one CRLF", () => {
  for (const brand of ["fungi", "vishnu", "computer"] as const) {
    const banner = renderBanner({
      brand,
      columns: 120,
      interactive: true,
      noColor: false,
      rawPty: true,
    });
    expect(banner.endsWith("\r\n")).toBe(true);
    expect(banner.split("\r\n")).toHaveLength(2);
    expect(banner).not.toContain("\r\r\n");
  }
});

it.each([80, 120])(
  "FTUX prose wraps at word boundaries at %i columns without breaking URLs",
  (columns) => {
    const output = Object.assign(new PassThrough(), { columns });
    let shown = "";
    output.on("data", (value: Buffer) => {
      shown += value.toString();
    });
    const cli = new Cli({ brand: "fungi", output, interactive: true, columns });
    const prose =
      "Waiting for the browser… Complete sign-in in your browser. If the callback does not complete, paste the final redirect URL here.";
    const url = "https://example.test/authorize?" + "copyable".repeat(30);
    cli.info(prose);
    const lines = stripVTControlCharacters(shown)
      .split("\n")
      .filter((line) => line.includes("  "))
      .map((line) => line.slice(3));
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => line.length <= columns - 3)).toBe(true);
    expect(lines.join(" ")).toBe(prose);
    for (const line of lines)
      for (const word of line.split(" "))
        expect(prose.split(" ")).toContain(word);
    cli.literal(url);
    expect(stripVTControlCharacters(shown).split("\n")).toContain(`│  ${url}`);
    // Width follows the real output after a resize, not the initial columns.
    output.columns = 60;
    shown = "";
    cli.info(prose);
    expect(
      stripVTControlCharacters(shown)
        .split("\n")
        .every((line) => line.length <= 60),
    ).toBe(true);
  },
);

it("review cancellation prose keeps every wrapped continuation in its frame", () => {
  const output = Object.assign(new PassThrough(), { columns: 80 });
  let shown = "";
  output.on("data", (value: Buffer) => {
    shown += value.toString();
  });
  const cli = new Cli({
    brand: "fungi",
    output,
    interactive: true,
    columns: 80,
  });
  cli.cancel(
    "Sign-in cancelled. To try again, run fungi login --provider fungi --hub https://staging.fungi.computer",
  );
  const lines = stripVTControlCharacters(shown).split("\n").filter(Boolean);
  expect(lines.length).toBeGreaterThan(1);
  expect(lines[0]?.startsWith("└  ")).toBe(true);
  expect(lines.slice(1).every((line) => line.startsWith("│  "))).toBe(true);
  expect(lines.every((line) => line.length <= 80)).toBe(true);
});
