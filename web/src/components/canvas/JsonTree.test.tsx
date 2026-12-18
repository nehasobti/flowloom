import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { JsonTree } from "./JsonTree";

afterEach(cleanup);

describe("JsonTree", () => {
  it("renders strings, numbers, booleans, null, arrays, and collapsible objects", () => {
    render(
      <JsonTree
        value={{
          name: "Dana",
          amount: 250,
          vip: true,
          note: null,
          tags: ["lead", "web"],
        }}
      />,
    );

    expect(screen.getByText('"Dana"')).toBeTruthy();
    expect(screen.getByText("250")).toBeTruthy();
    expect(screen.getByText("true")).toBeTruthy();
    expect(screen.getByText("null")).toBeTruthy();
    expect(screen.getByText('"lead"')).toBeTruthy();

    // Collapse the tags array
    const toggles = screen.getAllByRole("button", { expanded: true });
    const tagsToggle = toggles.find((btn) => btn.textContent?.includes('"tags"'));
    expect(tagsToggle).toBeTruthy();
    fireEvent.click(tagsToggle!);
    expect(screen.queryByText('"lead"')).toBeNull();
    expect(tagsToggle!.textContent).toContain("[2 items]");
  });

  it("truncates long strings with a show more toggle", () => {
    const longText = "x".repeat(220);
    render(<JsonTree value={{ message: longText }} maxStringLength={50} />);

    expect(screen.queryByText(JSON.stringify(longText))).toBeNull();
    const showMore = screen.getByRole("button", { name: "show more" });
    fireEvent.click(showMore);
    expect(screen.getByText(JSON.stringify(longText))).toBeTruthy();
    expect(screen.getByRole("button", { name: "show less" })).toBeTruthy();
  });

  it("truncates values larger than 200 KB and displays a truncated badge", () => {
    const largeValue = { payload: "z".repeat(210 * 1024) };
    render(<JsonTree value={largeValue} />);

    expect(screen.getByText("truncated")).toBeTruthy();
  });
});
