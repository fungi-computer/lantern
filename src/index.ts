import process from "node:process";
import type { Readable, Writable } from "node:stream";
import { ReadStream, WriteStream } from "node:tty";
import { getColumns } from "@clack/core";
import * as prompts from "@clack/prompts";
import { selectPrompt, textPrompt, passwordPrompt } from "./prompts.js";
import { wrapAnsi } from "fast-wrap-ansi";
import { renderBanner, type CliBrand } from "./banner.js";
import { searchChoices, type SearchOptions } from "./search.js";
export type { SearchChoice, SearchOptions } from "./search.js";

export { isCancel } from "@clack/prompts";
export type { Option, PasswordOptions, TextOptions } from "@clack/prompts";
export { renderBanner } from "./banner.js";

export type CliOptions = {
  brand: CliBrand;
  input?: Readable;
  output?: Writable;
  interactive?: boolean;
  columns?: number;
  /** Contextual cancellation help, rendered by each prompt. */
  cancelHint?: string;
};

/** Own terminal presentation; callers retain commands, credentials and state. */
export class Cli {
  readonly interactive: boolean;
  private readonly input: Readable;
  private readonly output: Writable;
  private readonly noColor: boolean;
  private readonly brand: CliBrand;
  private readonly columns: number;
  private readonly cancelHint: string;
  private progress:
    | {
        log: ReturnType<typeof prompts.taskLog>;
        active: number;
        failed: boolean;
      }
    | undefined;

  constructor(options: CliOptions) {
    this.input = options.input ?? process.stdin;
    this.output = options.output ?? process.stdout;
    this.interactive =
      options.interactive ??
      (this.input instanceof ReadStream &&
        this.input.isTTY &&
        this.output instanceof WriteStream &&
        this.output.isTTY);
    this.noColor =
      process.env.NO_COLOR !== undefined || process.env.TERM === "dumb";
    this.brand = options.brand;
    this.cancelHint = options.cancelHint ?? "Esc to go back · Ctrl+C exit";
    this.columns =
      options.columns ??
      (this.output instanceof WriteStream ? this.output.columns : 80);
  }

  welcome(message: string): void {
    this.output.write(
      renderBanner({
        brand: this.brand,
        columns: this.columns,
        interactive: this.interactive,
        noColor: this.noColor,
      }),
    );
    if (this.interactive) prompts.intro(message, { output: this.output });
    else this.output.write(`${message}\n`);
  }

  select<Value>(
    options: prompts.SelectOptions<Value>,
    cancelHint = this.cancelHint,
  ): Promise<Value | symbol> {
    this.requireTerminal();
    return selectPrompt(options, this.input, this.output, cancelHint);
  }

  text(options: prompts.TextOptions): Promise<string | symbol> {
    this.requireTerminal();
    return textPrompt(options, this.input, this.output, this.cancelHint);
  }

  search(options: SearchOptions): Promise<string | symbol> {
    this.requireTerminal();
    return searchChoices(options, this.input, this.output, this.cancelHint);
  }

  password(options: prompts.PasswordOptions): Promise<string | symbol> {
    this.requireTerminal();
    return passwordPrompt(options, this.input, this.output, this.cancelHint);
  }

  confirm(options: prompts.ConfirmOptions): Promise<boolean | symbol> {
    if (!this.interactive) return Promise.resolve(false);
    return prompts.confirm({
      ...options,
      input: this.input,
      output: this.output,
    });
  }

  /** Plain terminal text, word-wrapped by the shared prompt layout. */
  message(message: string): void {
    this.output.write(`${this.prose(message, 0)}\n`);
  }

  info(message: string): void {
    if (this.interactive)
      prompts.log.info(this.prose(message), { output: this.output });
    else this.output.write(`${message}\n`);
  }

  /**
   * Show copyable text (a URL or command) as one unbroken logical line. `info()` and
   * `step()` add a status symbol; this keeps only the frame's "│" bar before
   * the value and never inserts a line break, so the terminal soft-wraps it and
   * a selection from its first character copies the whole value.
   */
  literal(value: string): void {
    if (this.interactive)
      prompts.log.message(value, { output: this.output, spacing: 0 });
    else this.output.write(`${value}\n`);
  }

  /**
   * An OSC 8 hyperlink around a short label, for terminals that render it.
   * Falls back to the plain label when output is non-interactive, piped, or
   * NO_COLOR/dumb — the same signal `info()` already uses to decide whether
   * to use clack's styling at all.
   */
  link(label: string, url: string): string {
    if (!this.interactive || this.noColor) return label;
    return `\u001B]8;;${url}\u0007${label}\u001B]8;;\u0007`;
  }

  /**
   * A boxed summary such as "Oyster is running": a titled Clack note in a
   * terminal, a title line followed by indented lines when piped.
   */
  note(title: string, lines: readonly string[]): void {
    if (this.interactive)
      prompts.note(lines.join("\n"), title, { output: this.output });
    else
      this.output.write(
        `${title}\n${lines.map((line) => `  ${line}`).join("\n")}\n`,
      );
  }

  /** A non-fatal problem and the exact step that works around it. */
  warn(title: string, next: string): void {
    if (this.progress !== undefined) {
      this.progress.log.group(`Warning: ${title}`).message(next);
      return;
    }
    if (this.interactive) {
      prompts.log.warn(this.prose(title), { output: this.output });
      prompts.log.message(this.prose(next), {
        output: this.output,
        spacing: 0,
      });
    } else this.output.write(`warning: ${title}\n  next: ${next}\n`);
  }

  /** A failure and the exact next step, for the end of a failed command. */
  problem(title: string, next: string): void {
    if (this.interactive) {
      prompts.cancel(this.prose(title, 3, "│  "), { output: this.output });
      prompts.note(next, "Next step", { output: this.output });
    } else this.output.write(`error: ${title}\n  next: ${next}\n`);
  }

  step(message: string): void {
    if (this.interactive)
      prompts.log.step(this.prose(message), { output: this.output });
    else this.output.write(`${message}\n`);
  }

  outro(message: string): void {
    if (this.interactive)
      prompts.outro(this.prose(message, 3, "│  "), { output: this.output });
    else this.output.write(`${message}\n`);
  }

  cancel(message: string): void {
    if (this.interactive)
      prompts.cancel(this.prose(message, 3, "│  "), { output: this.output });
    else this.output.write(`${message}\n`);
  }

  /** Report work without taking input or cancellation ownership from its caller. */
  async task<T>(
    message: string,
    work: (update: (message: string) => void) => Promise<T>,
  ): Promise<T> {
    // Independent taskLog instances erase each other's terminal rows. One
    // native log owns this Cli's overlapping work; each task owns one group.
    let progress = this.progress;
    if (this.interactive && !this.noColor && this.columns > 0) {
      progress ??= {
        log: prompts.taskLog({
          title: "Progress",
          output: this.output,
          limit: 1,
        }),
        active: 0,
        failed: false,
      };
      this.progress = progress;
      progress.active += 1;
    }
    const row = progress?.log.group(message);
    const detail = (line: string): string =>
      line.startsWith(`${message} · `) ? line.slice(message.length + 3) : line;
    if (row === undefined) this.step(message);
    else row.message("starting");
    try {
      let last = message;
      const result = await work((next) => {
        if (next === last) return;
        last = next;
        if (row) row.message(detail(next));
        else this.step(next);
      });
      if (row) row.success(last === message ? "done" : detail(last));
      return result;
    } catch (cause) {
      if (progress) progress.failed = true;
      if (row)
        row.error(
          `${message}: ${cause instanceof Error && cause.name === "AbortError" ? "stopped" : "failed"}`,
        );
      throw cause;
    } finally {
      if (progress !== undefined && --progress.active === 0) {
        this.progress = undefined;
        if (progress.failed) progress.log.error("Progress", { showLog: true });
        else progress.log.success("Progress", { showLog: true });
      }
    }
  }

  /** Shared doctor checklist; the caller owns what constitutes a pass. */
  checklist(): (label: string, ok: boolean, detail: string) => void {
    return (label, ok, detail) => {
      const message = `${ok ? "PASS" : "FAIL"} ${label}: ${detail}`;
      if (this.interactive) {
        const report = ok ? prompts.log.success : prompts.log.error;
        report(this.prose(message), { output: this.output });
      } else this.output.write(`${message}\n`);
    };
  }

  /** Clack adds a three-column gutter; Copyable text uses literal() instead of prose. */
  private prose(message: string, gutter = 3, continuation = ""): string {
    if (!this.interactive) return message;
    const columns =
      "columns" in this.output ? getColumns(this.output) : this.columns;
    return wrapAnsi(message, Math.max(1, columns - gutter), {
      hard: false,
    }).replaceAll("\n", `\n${continuation}`);
  }

  private requireTerminal(): void {
    if (!this.interactive)
      throw new Error(
        `${this.brand}: this prompt needs a terminal; use explicit command options for automation.`,
      );
  }
}
