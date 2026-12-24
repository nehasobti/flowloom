import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DataInsertTargetHandle } from "@/lib/canvas/data-insert";
import type { SuggestionSources } from "@/lib/canvas/expression-suggest";
import { ExpressionInput } from "./ExpressionSuggestions";

const SOURCES: SuggestionSources = {
  functions: [
    {
      name: "upper",
      signature: "upper(text: string) -> string",
      description: "Converts text to uppercase.",
      example: "upper('hi')",
    },
    {
      name: "lower",
      signature: "lower(text: string) -> string",
      description: "Converts text to lowercase.",
      example: "lower('HI')",
    },
  ],
  stepNames: ["Manual trigger"],
  sampleInput: { name: "Dana", customer: { city: "Pune" } },
  sampleOutputsByName: new Map([["Manual trigger", { name: "Dana" }]]),
};

function Harness({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <ExpressionInput aria-label="Expr field" value={value} onChange={setValue} sources={SOURCES} />
  );
}

describe("ExpressionInput & ExpressionSuggestions", () => {
  afterEach(() => {
    cleanup();
  });

  it("supports keyboard navigation, Enter insertion with cursor between (), and Escape close", () => {
    render(<Harness />);
    const input = screen.getByRole("combobox", { name: "Expr field" }) as HTMLInputElement;
    expect(input.getAttribute("aria-expanded")).toBe("false");

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Hi {{ up", selectionStart: 8 } });
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("listbox", { name: "Expression suggestions" })).toBeTruthy();
    expect(screen.getByRole("option", { name: /upper/ })).toBeTruthy();

    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("Hi {{ upper() }}");
    expect(input.selectionStart).toBe("Hi {{ upper(".length);

    // Type $json. -> shows name and customer; ArrowDown selects customer; Escape closes
    fireEvent.change(input, {
      target: { value: "Hi {{ upper($json.) }}", selectionStart: "Hi {{ upper($json.".length },
    });
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining("name"),
      expect.stringContaining("customer"),
    ]);
    expect(options[0]!.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(options[1]!.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(input.getAttribute("aria-expanded")).toBe("false");
  });

  it("inserts on mouseDown without losing focus and closes on blur", () => {
    render(<Harness />);
    const input = screen.getByRole("combobox", { name: "Expr field" }) as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '{{ $node["', selectionStart: 10 } });

    const option = screen.getByRole("option", { name: /Manual trigger/ });
    fireEvent.mouseDown(option);
    expect(input.value).toBe('{{ $node["Manual trigger"] }}');

    fireEvent.blur(input);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("falls back when document.execCommand is missing and calls onChange exactly once per insert", () => {
    const onChangeSpy = vi.fn();
    let registeredHandle: DataInsertTargetHandle | null = null;

    function SpyHarness() {
      const [value, setValue] = useState("Hi {{ ");
      return (
        <ExpressionInput
          aria-label="Spy field"
          value={value}
          dataInsertKind="text-expression"
          dataTargetId="field1"
          onRegisterDataTarget={(_id, handle) => {
            registeredHandle = handle;
          }}
          onChange={(next, opts) => {
            onChangeSpy(next, opts);
            setValue(next);
          }}
          sources={SOURCES}
        />
      );
    }

    // Confirm jsdom has no execCommand (or temporarily remove it)
    const originalExecCommand = document.execCommand;
    Object.defineProperty(document, "execCommand", {
      value: undefined,
      configurable: true,
      writable: true,
    });

    try {
      render(<SpyHarness />);
      const input = screen.getByRole("combobox", { name: "Spy field" }) as HTMLInputElement;
      fireEvent.focus(input);
      expect(registeredHandle).not.toBeNull();

      // Data panel insert calls onChange once with fromDataInsert: true and auto-closes }}
      let res!: ReturnType<DataInsertTargetHandle["insert"]>;
      act(() => {
        res = registeredHandle!.insert({
          expressionPath: "$json.customer.city",
          source: "input",
          fieldPath: "customer.city",
        });
      });
      expect(res.ok).toBe(true);
      expect(onChangeSpy).toHaveBeenCalledTimes(1);
      expect(onChangeSpy).toHaveBeenLastCalledWith("Hi {{ $json.customer.city }}", {
        fromDataInsert: true,
      });
      expect(input.value).toBe("Hi {{ $json.customer.city }}");
      expect(input.selectionStart).toBe("Hi {{ $json.customer.city".length);

      // Accepting a suggestion also calls onChange once
      onChangeSpy.mockClear();
      fireEvent.change(input, { target: { value: "Hi {{ up", selectionStart: 8 } });
      onChangeSpy.mockClear();
      fireEvent.keyDown(input, { key: "Enter" });
      expect(onChangeSpy).toHaveBeenCalledTimes(1);
      expect(onChangeSpy).toHaveBeenLastCalledWith("Hi {{ upper() }}", undefined);
    } finally {
      Object.defineProperty(document, "execCommand", {
        value: originalExecCommand,
        configurable: true,
        writable: true,
      });
    }
  });
});
