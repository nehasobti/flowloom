import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function parseBlockTokens(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]+)\\}`));
  if (!match?.[1]) {
    throw new Error(`Missing CSS block for selector: ${selector}`);
  }
  const tokens: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const tokenMatch = line.match(/(--[a-z0-9-]+)\s*:\s*([^;]+);/i);
    if (tokenMatch?.[1] && tokenMatch[2]) {
      tokens[tokenMatch[1]] = tokenMatch[2].trim();
    }
  }
  return tokens;
}

function hexToRgb(hex: string): [number, number, number] {
  const normalized = hex.replace(/^#/, "");
  if (normalized.length !== 6) {
    throw new Error(`Expected 6-digit hex color, got: ${hex}`);
  }
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return [r, g, b];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("tokens.css WCAG 2.2 AA contrast", () => {
  const tokensPath = path.resolve(import.meta.dirname, "tokens.css");
  const css = fs.readFileSync(tokensPath, "utf8");
  const lightTokens = parseBlockTokens(css, ":root");
  const darkTokens = parseBlockTokens(css, ':root[data-theme="dark"]');

  const pairs: ReadonlyArray<[string, string]> = [
    ["--color-text", "--color-bg"],
    ["--color-text-muted", "--color-bg"],
    ["--color-accent-contrast", "--color-accent"],
    ["--color-danger", "--color-bg"],
    ["--color-danger-contrast", "--color-danger"],
  ];

  for (const [themeName, tokens] of [
    ["light", lightTokens],
    ["dark", darkTokens],
  ] as const) {
    for (const [fg, bg] of pairs) {
      it(`${themeName} theme meets 4.5:1 for ${fg} on ${bg}`, () => {
        const fgColor = tokens[fg];
        const bgColor = tokens[bg];
        expect(fgColor).toBeDefined();
        expect(bgColor).toBeDefined();
        const ratio = contrastRatio(fgColor!, bgColor!);
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});
