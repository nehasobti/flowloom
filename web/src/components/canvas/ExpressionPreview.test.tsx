import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ExpressionPreview, formatPreviewValue } from "./ExpressionPreview";

describe("ExpressionPreview", () => {
  afterEach(() => {
    cleanup();
  });

  it("formats strings, empty strings, numbers, booleans, null, and JSON objects/arrays", () => {
    expect(formatPreviewValue("Hi Dana")).toBe("Hi Dana");
    expect(formatPreviewValue("")).toBe("(empty text)");
    expect(formatPreviewValue(500)).toBe("500");
    expect(formatPreviewValue(true)).toBe("true");
    expect(formatPreviewValue(null)).toBe("null");
    expect(formatPreviewValue({ a: 1 })).toBe('{"a":1}');
    expect(formatPreviewValue([1, 2])).toBe("[1,2]");
  });

  it("renders ok preview with 200-char truncation and 1000-char title, error preview, and no_run hint", () => {
    const longText = "x".repeat(1200);
    const { rerender } = render(<ExpressionPreview state={{ kind: "ok", value: longText }} />);
    const okEl = screen.getByText(/Preview:/);
    expect(okEl.getAttribute("aria-live")).toBe("polite");
    expect(okEl.textContent).toBe(`Preview: ${"x".repeat(200)}…`);
    expect(okEl.getAttribute("title")).toBe(`${"x".repeat(1000)}…`);

    rerender(
      <ExpressionPreview
        state={{ kind: "error", message: "Operator '*' requires numbers" }}
        fieldPath="values.greeting"
      />,
    );
    expect(screen.getByText(/Preview error:/).textContent).toBe(
      "Preview error: values.greeting: Operator '*' requires numbers",
    );

    rerender(<ExpressionPreview state={{ kind: "no_run" }} />);
    expect(screen.getByText("Run once to see a preview")).toBeTruthy();
  });
});
