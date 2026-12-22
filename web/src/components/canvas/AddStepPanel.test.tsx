import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordRecentStep } from "@/lib/canvas/step-preferences";
import type { NodeTypeDescriptor } from "@/lib/node-types";
import { AddStepPanel } from "./AddStepPanel";

const SAMPLE_NODE_TYPES: NodeTypeDescriptor[] = [
  {
    type: "manualTrigger",
    version: 1,
    label: "Manual trigger",
    defaultName: "Manual trigger",
    description: "Run this workflow on demand with test data",
    group: "triggers",
    icon: "manualTrigger",
    trigger: true,
    inputs: 0,
    outputs: ["main"],
  },
  {
    type: "set",
    version: 1,
    label: "Set",
    defaultName: "Set",
    description: "Set or add fields on the current item",
    group: "actions",
    icon: "set",
    trigger: false,
    inputs: 1,
    outputs: ["main"],
  },
  {
    type: "if",
    version: 1,
    label: "If",
    defaultName: "If",
    description: "Branch into true or false paths by a condition",
    group: "actions",
    icon: "if",
    trigger: false,
    inputs: 1,
    outputs: ["true", "false"],
  },
];

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(cleanup);

describe("AddStepPanel", () => {
  it("renders Favourites, Recently used, Triggers, and Actions, toggles stars, and navigates in order by keyboard", () => {
    recordRecentStep("set");
    const onAddStep = vi.fn();
    const onClose = vi.fn();

    render(
      <AddStepPanel
        open={true}
        hasTrigger={true}
        nodeTypes={SAMPLE_NODE_TYPES}
        onToggle={vi.fn()}
        onClose={onClose}
        onAddStep={onAddStep}
      />,
    );

    // Initially Recently used shows Set, no Favourites section
    const recentGroup = screen.getByRole("group", { name: "Recently used" });
    expect(within(recentGroup).getByRole("option", { name: /^Set/ })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Favourites" })).toBeNull();

    // Star "If" -> Favourites section appears with If
    const starIf = screen.getByRole("button", { name: "Add If to favourites" });
    expect(starIf.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(starIf);

    const favGroup = screen.getByRole("group", { name: "Favourites" });
    expect(within(favGroup).getByRole("option", { name: /^If/ })).toBeTruthy();
    const unstarButtons = screen.getAllByRole("button", { name: "Remove If from favourites" });
    expect(unstarButtons[0]!.getAttribute("aria-pressed")).toBe("true");

    // Keyboard order: Favourites (If) -> Recently used (Set) -> Actions (Set, If); trigger is disabled
    const search = screen.getByLabelText("Search steps");
    // Index 0 = If (in Favourites); ArrowDown -> Index 1 = Set (in Recently used); Enter picks Set
    const scrollIntoViewSpy = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoViewSpy;
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({ block: "nearest" });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onAddStep).toHaveBeenCalledWith("set");
    expect(onClose).toHaveBeenCalled();
  });

  it("moves focus to the search box when removing a focused favourite from the Favourites section", () => {
    render(
      <AddStepPanel
        open={true}
        hasTrigger={true}
        nodeTypes={SAMPLE_NODE_TYPES}
        onToggle={vi.fn()}
        onClose={vi.fn()}
        onAddStep={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add If to favourites" }));
    const favGroup = screen.getByRole("group", { name: "Favourites" });
    const removeButton = within(favGroup).getByRole("button", {
      name: "Remove If from favourites",
    });
    removeButton.focus();
    expect(document.activeElement).toBe(removeButton);

    fireEvent.click(removeButton);
    expect(screen.queryByRole("group", { name: "Favourites" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText("Search steps"));
  });

  it("focuses Retry in error state, keeps focus on Retry if retry fails, and focuses search once loaded", () => {
    const onRetryLoad = vi.fn();
    const { rerender } = render(
      <AddStepPanel
        open={true}
        hasTrigger={false}
        nodeTypes={null}
        loadingNodeTypes={false}
        onRetryLoad={onRetryLoad}
        onToggle={vi.fn()}
        onClose={vi.fn()}
        onAddStep={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert").textContent).toContain("Could not load steps");
    const retry = screen.getByRole("button", { name: "Retry" });
    expect(document.activeElement).toBe(retry);
    expect(screen.queryByRole("option")).toBeNull();

    // Retry starts loading, then fails (nodeTypes stays null) -> Retry regains focus
    fireEvent.click(retry);
    expect(onRetryLoad).toHaveBeenCalledTimes(1);
    rerender(
      <AddStepPanel
        open={true}
        hasTrigger={false}
        nodeTypes={null}
        loadingNodeTypes={true}
        onRetryLoad={onRetryLoad}
        onToggle={vi.fn()}
        onClose={vi.fn()}
        onAddStep={vi.fn()}
      />,
    );
    rerender(
      <AddStepPanel
        open={true}
        hasTrigger={false}
        nodeTypes={null}
        loadingNodeTypes={false}
        onRetryLoad={onRetryLoad}
        onToggle={vi.fn()}
        onClose={vi.fn()}
        onAddStep={vi.fn()}
      />,
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Retry" }));

    // Retry succeeds -> search box receives focus
    rerender(
      <AddStepPanel
        open={true}
        hasTrigger={false}
        nodeTypes={SAMPLE_NODE_TYPES}
        loadingNodeTypes={false}
        onRetryLoad={onRetryLoad}
        onToggle={vi.fn()}
        onClose={vi.fn()}
        onAddStep={vi.fn()}
      />,
    );
    expect(document.activeElement).toBe(screen.getByLabelText("Search steps"));
  });
});
