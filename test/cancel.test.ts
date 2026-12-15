import { PassThrough } from "node:stream";
import { expect, it } from "vitest";
import { Cli, isCancel } from "../src/index.js";

it.each(["select", "text", "password", "search"] as const)(
  "%s clears its cancelled frame without recording an unchosen value",
  async (kind) => {
    for (const key of ["\u0003", "\u001b"]) {
      const input = new PassThrough();
      const output = new PassThrough();
      const cli = new Cli({
        brand: "fungi",
        interactive: true,
        input,
        output,
        cancelHint: "Esc to go back · Ctrl+C exits setup",
      });
      let cancelling = false;
      let cancelledOutput = "";
      let displayed = "";
      output.on("data", (value: Buffer) => {
        displayed += value.toString();
        if (cancelling) cancelledOutput += value.toString();
      });
      const message = "Unanswered question";
      const answer =
        kind === "select"
          ? cli.select({
              message,
              options: [{ value: "one", label: "Unchosen account" }],
            })
          : kind === "text"
            ? cli.text({ message })
            : kind === "password"
              ? cli.password({ message })
              : cli.search({
                  message,
                  choices: [{ value: "one", label: "Unchosen account" }],
                });
      expect(displayed).toContain("Esc to go back");
      expect(displayed).toContain("Ctrl+C exits setup");
      cancelling = true;
      input.write(key);
      expect(isCancel(await answer)).toBe(true);
      expect(cancelledOutput).not.toContain("Unchosen account");
      expect(cancelledOutput).not.toContain(message);
      expect(cancelledOutput).not.toContain("Cancelled");
      expect(input.listenerCount("keypress")).toBe(0);
      input.destroy();
      output.destroy();
    }
  },
);
