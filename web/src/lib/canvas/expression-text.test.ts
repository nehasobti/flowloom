import { describe, expect, it } from "vitest";
import {
  containsExpression,
  containsUnclosedExpressionInJson,
  hasUnclosedExpression,
  isSingleExpression,
} from "@/lib/canvas/expression-text";

describe("expression-text", () => {
  it("detects expressions, single expressions, and unclosed expressions", () => {
    expect(containsExpression("Hi {{ $json.name }}")).toBe(true);
    expect(containsExpression("plain text")).toBe(false);
    expect(containsExpression("Hi {{ $json.name")).toBe(false);

    expect(isSingleExpression("{{ $json.amount * 2 }}")).toBe(true);
    expect(isSingleExpression("  {{ { a: 1 } }}  ")).toBe(true);
    expect(isSingleExpression("Hi {{ $json.amount }}")).toBe(false);
    expect(isSingleExpression("{{ a }} {{ b }}")).toBe(false);
    expect(isSingleExpression("{{ }}")).toBe(false);

    expect(hasUnclosedExpression("Hi {{ $json.x")).toBe(true);
    expect(hasUnclosedExpression("{{ $json.a }} and {{ $json.b")).toBe(true);
    expect(hasUnclosedExpression("{{ { a: { b: 1 } } }}")).toBe(false);
    expect(hasUnclosedExpression('{{ "}}" }}')).toBe(false);
    expect(hasUnclosedExpression("plain")).toBe(false);

    expect(containsUnclosedExpressionInJson({ nested: ["{{ $json.x"] })).toBe(true);
    expect(containsUnclosedExpressionInJson({ nested: ["{{ $json.x }}"] })).toBe(false);
  });
});
