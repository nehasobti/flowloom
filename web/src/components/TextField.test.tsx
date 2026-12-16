import { createRef } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { TextField } from "./TextField";

afterEach(cleanup);

describe("TextField", () => {
  it("links label to input and forwards ref", () => {
    const ref = createRef<HTMLInputElement>();
    render(<TextField ref={ref} label="Email" placeholder="you@example.com" />);

    const input = screen.getByLabelText("Email");
    expect(ref.current).toBe(input);
    expect(input.getAttribute("aria-invalid")).toBeNull();
  });

  it("links hint and error via aria-describedby and sets aria-invalid on error", () => {
    render(
      <TextField
        id="slug-field"
        label="Slug"
        hint="Lowercase letters and hyphens"
        error="Slug is already taken"
      />,
    );

    const input = screen.getByLabelText("Slug");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe("slug-field-hint slug-field-error");
    expect(screen.getByRole("alert").textContent).toBe("Slug is already taken");
  });
});
