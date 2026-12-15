import { terminalPalette } from "@fungi.computer/stipe";

/** Semantic colors from the Stipe palette; internal to colorizeBanner. */
const cliColors = terminalPalette("mocha");
export type CliBrand = "fungi" | "vishnu" | "computer";
export type BannerOptions = {
  brand: CliBrand;
  columns: number;
  interactive: boolean;
  noColor: boolean;
  rawPty?: boolean;
};

const brandLabels = {
  fungi: "fungi",
  vishnu: "vishnu",
  computer: "Fungi Computer",
} as const satisfies Record<CliBrand, string>;

/** Apply the brand tint to a terminal label. */
export function colorizeBanner(art: string, brand: CliBrand = "fungi"): string {
  const primary = brand === "vishnu" ? cliColors?.blue : cliColors?.primary;
  if (primary === undefined) return art;
  const rgb = [1, 3, 5].map((start) =>
    parseInt(primary.slice(start, start + 2), 16),
  );
  return `\u001b[38;2;${rgb.join(";")}m${art}\u001b[0m`;
}

/** Browser-safe renderer. Raw terminal writes need CRLF; ordinary TTYs own ONLCR. */
export function renderBanner(options: BannerOptions): string {
  const label = brandLabels[options.brand];
  const styled =
    options.interactive && !options.noColor && options.columns >= 60
      ? colorizeBanner(label, options.brand)
      : label;
  const banner = `${styled}\n`;
  return options.rawPty ? banner.replace(/\r?\n/gu, "\r\n") : banner;
}
