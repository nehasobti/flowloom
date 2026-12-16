import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Spinner } from "./Spinner";

afterEach(cleanup);

describe("Spinner", () => {
  it("renders with status role and default accessible label", () => {
    render(<Spinner />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Loading");
  });

  it("renders a custom accessible label", () => {
    render(<Spinner size="sm" label="Saving" />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Saving");
  });
});
