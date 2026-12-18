import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NewWorkflowDialog } from "./NewWorkflowDialog";

afterEach(cleanup);

function DialogHarness({ onSubmit = vi.fn(async (prev) => prev) }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open modal
      </button>
      <NewWorkflowDialog
        open={open}
        onClose={() => setOpen(false)}
        workspaceId="ws-1"
        workspaceSlug="acme"
        action={onSubmit}
      />
    </div>
  );
}

describe("NewWorkflowDialog", () => {
  it("validates empty workflow name before submitting", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async (prev) => prev);
    render(<DialogHarness onSubmit={onSubmit} />);

    await user.click(screen.getByRole("button", { name: "Open modal" }));
    await user.click(screen.getByRole("button", { name: "Create workflow" }));

    expect(screen.getByText("Workflow name must be between 1 and 100 characters.")).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("traps focus inside the dialog and returns focus on Escape", async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);

    const trigger = screen.getByRole("button", { name: "Open modal" });
    await user.click(trigger);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText(/Workflow name/));

    // Shift+Tab from first focusable wraps to the last button inside the dialog
    const closeBtn = screen.getByRole("button", { name: "Close dialog" });
    closeBtn.focus();
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Create workflow" }));

    // Tab from last focusable wraps back to the first button inside the dialog
    await user.keyboard("{Tab}");
    expect(document.activeElement).toBe(closeBtn);

    // Escape closes the dialog and returns focus to the trigger button
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
