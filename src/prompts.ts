import { PasswordPrompt, SelectPrompt } from "@clack/core";
import {
  limitOptions,
  symbol,
  type PasswordOptions,
  type SelectOptions,
} from "@clack/prompts";
import { styleText } from "node:util";
import type { Readable, Writable } from "node:stream";

/** Clack owns decoding and terminal restoration; backing out leaves no answer row. */
export async function selectPrompt<Value>(
  options: SelectOptions<Value>,
  input: Readable,
  output: Writable,
): Promise<Value | symbol> {
  const answer = await new SelectPrompt<(typeof options.options)[number]>({
    ...options,
    input,
    output,
    render() {
      if (this.state === "cancel") return "";
      const heading = `${symbol(this.state)}  ${options.message}`;
      const label = (option: (typeof options.options)[number]) =>
        option.label ?? String(option.value);
      if (this.state === "submit") {
        const selected = this.options[this.cursor];
        return `${heading}\n   ${selected === undefined ? "" : label(selected)}`;
      }
      const rows = limitOptions({
        options: this.options,
        cursor: this.cursor,
        output,
        maxItems: options.maxItems ?? 7,
        rowPadding: 4,
        columnPadding: 3,
        style: (option, active) =>
          `${active ? styleText("cyan", "●") : "○"} ${option.disabled ? styleText("dim", label(option)) : label(option)}${option.hint ? `  ${styleText("dim", option.hint)}` : ""}`,
      });
      return [
        heading,
        ...rows.map((row) => `│  ${row}`),
        ...(options.showInstructions === false
          ? []
          : ["│  ↑↓ choose · Enter select · Esc back"]),
        "└",
      ].join("\n");
    },
  }).prompt();
  if (answer === undefined)
    throw new Error("Prompt completed without an answer.");
  return answer;
}

/** PasswordPrompt keeps the value masked, including validation and cancellation. */
export async function passwordPrompt(
  options: PasswordOptions,
  input: Readable,
  output: Writable,
): Promise<string | symbol> {
  const answer = await new PasswordPrompt({
    ...options,
    input,
    output,
    render() {
      if (this.state === "cancel") return "";
      const heading = `${symbol(this.state)}  ${options.message}`;
      if (this.state === "submit") return `${heading}\n   Entered`;
      if (this.state === "error" && options.clearOnError) this.clear();
      return [
        heading,
        `│  ${this.userInputWithCursor}`,
        `│  ${this.state === "error" ? this.error : ""}`,
        "│  Esc to go back · Ctrl-C quit",
        "└",
      ].join("\n");
    },
  }).prompt();
  if (answer === undefined)
    throw new Error("Prompt completed without an answer.");
  return answer;
}
