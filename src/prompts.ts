import {
  PasswordPrompt,
  SelectPrompt,
  TextPrompt,
  type State,
} from "@clack/core";
import {
  limitOptions,
  symbol,
  S_PASSWORD_MASK,
  S_RADIO_ACTIVE,
  S_RADIO_INACTIVE,
  type PasswordOptions,
  type SelectOptions,
  type TextOptions,
} from "@clack/prompts";
import type { Readable, Writable } from "node:stream";
import { styleText } from "node:util";

/** Clack owns input and erasing the previous frame; cancelled choices leave no record. */
function frame(
  state: State,
  message: string,
  lines: readonly string[],
  hint: string,
  error?: string,
  guide = true,
) {
  if (state === "cancel") return "";
  const prefix = guide ? "│  " : "";
  return [
    `${symbol(state)}  ${message}`,
    ...lines.map((line) => `${prefix}${line}`),
    ...(state === "submit"
      ? []
      : [
          ...(error ? [`${prefix}${styleText("yellow", error)}`] : []),
          `${guide ? "└  " : ""}${styleText("dim", hint)}`,
        ]),
  ].join("\n");
}

export async function selectPrompt<Value>(
  options: SelectOptions<Value>,
  input: Readable,
  output: Writable,
  hint: string,
): Promise<Value | symbol> {
  const rows = options.options.map((option) => ({
    value: option.value,
    label: option.label ?? String(option.value),
    hint: option.hint,
    disabled: option.disabled ?? false,
  }));
  const result = await new SelectPrompt({
    ...options,
    options: rows,
    input,
    output,
    render() {
      const page: Parameters<typeof limitOptions<(typeof rows)[number]>>[0] = {
        options: this.options,
        cursor: this.cursor,
        output,
        rowPadding: 4,
        columnPadding: 3,
        style: (row, active) =>
          `${active ? S_RADIO_ACTIVE : S_RADIO_INACTIVE} ${row.disabled ? styleText("dim", row.label) : row.label}${row.hint ? ` ${styleText("dim", row.hint)}` : ""}`,
      };
      if (options.maxItems !== undefined) page.maxItems = options.maxItems;
      const lines =
        this.state === "submit"
          ? [this.options[this.cursor]?.label ?? ""]
          : limitOptions(page);
      return frame(
        this.state,
        options.message,
        lines,
        options.showInstructions === false ? "" : `↑↓ choose · Enter · ${hint}`,
        undefined,
        options.withGuide,
      );
    },
  }).prompt();
  if (result === undefined)
    throw new Error("The choice prompt returned no answer");
  return result;
}

export async function textPrompt(
  options: TextOptions,
  input: Readable,
  output: Writable,
  hint: string,
): Promise<string | symbol> {
  const result = await new TextPrompt({
    ...options,
    input,
    output,
    render() {
      const value =
        this.state === "submit"
          ? (this.value ?? "")
          : this.userInput
            ? this.userInputWithCursor
            : (options.placeholder ?? styleText("inverse", " "));
      return frame(
        this.state,
        options.message,
        [value],
        hint,
        this.error,
        options.withGuide,
      );
    },
  }).prompt();
  if (result === undefined)
    throw new Error("The text prompt returned no answer");
  return result;
}

export async function passwordPrompt(
  options: PasswordOptions,
  input: Readable,
  output: Writable,
  hint: string,
): Promise<string | symbol> {
  const result = await new PasswordPrompt({
    ...options,
    mask: options.mask ?? S_PASSWORD_MASK,
    input,
    output,
    render() {
      const value =
        this.state === "submit" || this.state === "error"
          ? this.masked
          : this.userInputWithCursor;
      if (this.state === "error" && options.clearOnError) this.clear();
      return frame(
        this.state,
        options.message,
        [value],
        hint,
        this.error,
        options.withGuide,
      );
    },
  }).prompt();
  if (result === undefined)
    throw new Error("The password prompt returned no answer");
  return result;
}
