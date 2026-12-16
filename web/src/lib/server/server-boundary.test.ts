import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC_ROOT = path.resolve(process.cwd(), "src");
const SERVER_LIB_ROOT = path.resolve(SRC_ROOT, "lib", "server");

function collectSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(fullPath));
    } else if (
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
      !entry.name.endsWith(".test.ts") &&
      !entry.name.endsWith(".test.tsx")
    ) {
      files.push(fullPath);
    }
  }
  return files;
}

function isClientModule(content: string): boolean {
  const firstLine = content.trimStart().split(/\r?\n/, 1)[0]?.trim();
  return (
    firstLine === '"use client";' ||
    firstLine === "'use client';" ||
    firstLine === '"use client"' ||
    firstLine === "'use client'"
  );
}

function extractImportSpecifiers(content: string): string[] {
  const specifiers: string[] = [];
  const pattern = /\b(?:import|export)\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/g;
  for (const match of content.matchAll(pattern)) {
    if (match[1]) {
      specifiers.push(match[1]);
    }
  }
  return specifiers;
}

describe("server module import boundary", () => {
  it("forbids client components from importing anything in src/lib/server", () => {
    const violations: string[] = [];
    const files = collectSourceFiles(SRC_ROOT);

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      if (!isClientModule(content)) {
        continue;
      }

      for (const specifier of extractImportSpecifiers(content)) {
        if (specifier === "@/lib/server" || specifier.startsWith("@/lib/server/")) {
          violations.push(`${path.relative(SRC_ROOT, file)} imports ${specifier}`);
          continue;
        }
        if (specifier.startsWith(".")) {
          const resolved = path.resolve(path.dirname(file), specifier);
          if (
            resolved === SERVER_LIB_ROOT ||
            resolved.startsWith(`${SERVER_LIB_ROOT}${path.sep}`)
          ) {
            violations.push(`${path.relative(SRC_ROOT, file)} imports ${specifier}`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
