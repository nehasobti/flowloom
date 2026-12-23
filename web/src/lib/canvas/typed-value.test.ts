import { describe, expect, it } from "vitest";
import {
  formatReadOnlyJson,
  formatValueForInput,
  inferValueKind,
  isEditableTypedValue,
  isReadOnlyTypedValue,
  parseTypedValue,
} from "@/lib/canvas/typed-value";

describe("typed-value", () => {
  it("infers value types, formats values, and detects read-only JSON values", () => {
    expect(inferValueKind("hi")).toBe("text");
    expect(inferValueKind(42)).toBe("number");
    expect(inferValueKind(false)).toBe("boolean");

    expect(formatValueForInput(true, "boolean")).toBe("true");
    expect(formatValueForInput(42, "number")).toBe("42");
    expect(formatValueForInput("abc", "text")).toBe("abc");

    expect(isEditableTypedValue("hi")).toBe(true);
    expect(isEditableTypedValue(42)).toBe(true);
    expect(isEditableTypedValue(false)).toBe(true);
    expect(isEditableTypedValue(null)).toBe(false);
    expect(isEditableTypedValue({ a: 1 })).toBe(false);
    expect(isEditableTypedValue([1, 2])).toBe(false);

    expect(isReadOnlyTypedValue(undefined)).toBe(false);
    expect(isReadOnlyTypedValue(null)).toBe(true);
    expect(isReadOnlyTypedValue({ a: 1 })).toBe(true);
    expect(isReadOnlyTypedValue([1, 2])).toBe(true);

    expect(formatReadOnlyJson(null)).toBe("null");
    expect(formatReadOnlyJson([1, 2])).toContain("1");
  });

  it("parses typed values, allows single expression in number fields, and rejects unclosed expressions", () => {
    expect(parseTypedValue("42.5", "number")).toEqual({ ok: true, value: 42.5 });
    expect(parseTypedValue("abc", "number")).toEqual({ ok: false, error: "Enter a number" });
    expect(parseTypedValue("true", "boolean")).toEqual({ ok: true, value: true });
    expect(parseTypedValue("hello", "text")).toEqual({ ok: true, value: "hello" });

    expect(parseTypedValue("{{ $json.amount * 2 }}", "number")).toEqual({
      ok: true,
      value: "{{ $json.amount * 2 }}",
    });
    expect(parseTypedValue("Hi {{ $json.x", "text")).toEqual({
      ok: false,
      error: "Close the expression with }}",
    });
    expect(parseTypedValue("{{ $json.x", "number")).toEqual({
      ok: false,
      error: "Close the expression with }}",
    });
  });
});
