import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ExpressionErrorHint } from "./ExpressionErrorHint";

describe("ExpressionErrorHint", () => {
  afterEach(() => {
    cleanup();
  });
  it("wraps the [start, end) range in <mark> and renders the message in an alert", () => {
    const text = "Hi {{ $json. }}";
    render(
      <ExpressionErrorHint
        id="hint-1"
        text={text}
        error={{ start: 11, end: 12, message: "Expected property name" }}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert.id).toBe("hint-1");
    expect(alert.textContent).toContain("Expected property name");
    const mark = alert.querySelector("mark");
    expect(mark).not.toBeNull();
    expect(mark?.textContent).toBe(".");
  });

  it("renders a caret when start equals end", () => {
    render(
      <ExpressionErrorHint
        id="hint-2"
        text="{{ 1 + }}"
        error={{ start: 6, end: 6, message: "Unexpected end of expression" }}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert.querySelector("mark")).toBeNull();
    expect(alert.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(alert.textContent).toContain("Unexpected end of expression");
  });

  it("truncates long text around the error with ellipses", () => {
    const prefix = "a".repeat(50);
    const suffix = "b".repeat(50);
    const text = `${prefix}{{ $json. }}${suffix}`;
    const errStart = prefix.length + 8;
    render(
      <ExpressionErrorHint
        id="hint-3"
        text={text}
        error={{ start: errStart, end: errStart + 1, message: "Bad dot" }}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("…");
    expect(alert.textContent).not.toContain(prefix);
    expect(alert.textContent).not.toContain(suffix);
  });
});
