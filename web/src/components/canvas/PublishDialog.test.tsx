import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublishDialog, type PublishDialogSubmitResult } from "./PublishDialog";

afterEach(cleanup);

describe("PublishDialog", () => {
  it("shows webhook live note only when workflow has a webhook trigger", () => {
    const onClose = vi.fn();
    const onPublish = vi.fn().mockResolvedValue({ ok: true });

    const { rerender } = render(
      <PublishDialog
        open={true}
        hasWebhookTrigger={false}
        onClose={onClose}
        onPublish={onPublish}
      />,
    );
    expect(screen.getByRole("dialog", { name: "Publish workflow" })).toBeTruthy();
    expect(screen.queryByText("Live web address calls will use this version.")).toBeNull();

    rerender(
      <PublishDialog
        open={true}
        hasWebhookTrigger={true}
        onClose={onClose}
        onPublish={onPublish}
      />,
    );
    expect(screen.getByText("Live web address calls will use this version.")).toBeTruthy();
  });

  it("shows character count near the 500-character limit and prevents double-click submits", async () => {
    let resolvePublish!: (value: PublishDialogSubmitResult) => void;
    const onPublish = vi.fn(
      () =>
        new Promise<PublishDialogSubmitResult>((resolve) => {
          resolvePublish = resolve;
        }),
    );
    const onClose = vi.fn();

    render(
      <PublishDialog
        open={true}
        hasWebhookTrigger={false}
        onClose={onClose}
        onPublish={onPublish}
      />,
    );

    const textarea = screen.getByLabelText("What changed? (optional)") as HTMLTextAreaElement;
    expect(screen.queryByText(/\/ 500/)).toBeNull();

    fireEvent.change(textarea, { target: { value: "a".repeat(450) } });
    expect(screen.getByText("450 / 500")).toBeTruthy();

    const publishButton = screen.getByRole("button", { name: "Publish" });
    fireEvent.click(publishButton);
    fireEvent.click(publishButton);
    expect(onPublish).toHaveBeenCalledTimes(1);
    expect(onPublish).toHaveBeenCalledWith("a".repeat(450));

    resolvePublish({ ok: true });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("stays open and keeps typed text on error, and shows reload action on conflict", async () => {
    const onClose = vi.fn();
    const onPublish = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        code: "unavailable",
        message: "Couldn't save your latest changes. Retry saving before publishing.",
      })
      .mockResolvedValueOnce({
        ok: false,
        code: "revision_conflict",
        message: "Edited elsewhere – Reload",
      });

    render(
      <PublishDialog
        open={true}
        hasWebhookTrigger={false}
        onClose={onClose}
        onPublish={onPublish}
      />,
    );

    const textarea = screen.getByLabelText("What changed? (optional)") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "Fix pricing rule" } });

    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Couldn't save your latest changes");
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(textarea.value).toBe("Fix pricing rule");

    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Edited elsewhere – Reload" })).toBeTruthy();
    });
    expect(textarea.value).toBe("Fix pricing rule");
  });

  it("submits on Ctrl+Enter and closes only the dialog on Escape", async () => {
    const onClose = vi.fn();
    const onPublish = vi.fn().mockResolvedValue({ ok: true });
    const parentEscape = vi.fn();

    render(
      <div
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            parentEscape();
          }
        }}
      >
        <PublishDialog
          open={true}
          hasWebhookTrigger={false}
          onClose={onClose}
          onPublish={onPublish}
        />
      </div>,
    );

    const textarea = screen.getByLabelText("What changed? (optional)");
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(parentEscape).not.toHaveBeenCalled();

    fireEvent.change(textarea, { target: { value: "  Release 1  " } });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(onPublish).toHaveBeenCalledWith("Release 1"));
  });

  it("traps Tab and Shift+Tab inside the dialog, including while publishing", async () => {
    let resolvePublish!: (value: PublishDialogSubmitResult) => void;
    const onPublish = vi.fn(
      () =>
        new Promise<PublishDialogSubmitResult>((resolve) => {
          resolvePublish = resolve;
        }),
    );

    render(
      <div>
        <button type="button">Outside before</button>
        <PublishDialog
          open={true}
          hasWebhookTrigger={false}
          onClose={vi.fn()}
          onPublish={onPublish}
        />
        <button type="button">Outside after</button>
      </div>,
    );

    const dialog = screen.getByRole("dialog", { name: "Publish workflow" });
    const textarea = screen.getByLabelText("What changed? (optional)");
    const publishBtn = screen.getByRole("button", { name: "Publish" });

    // Shift+Tab from first focusable wraps to last focusable (Publish)
    textarea.focus();
    fireEvent.keyDown(textarea, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(publishBtn);

    // Tab from last focusable wraps back to textarea
    fireEvent.keyDown(publishBtn, { key: "Tab" });
    expect(document.activeElement).toBe(textarea);

    // While publishing (all inputs/buttons disabled), Tab & Shift+Tab stay inside the dialog
    fireEvent.click(publishBtn);
    expect((textarea as HTMLTextAreaElement).disabled).toBe(true);
    fireEvent.keyDown(document.activeElement ?? dialog, { key: "Tab" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement ?? dialog, { key: "Tab", shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);

    resolvePublish({ ok: true });
    await waitFor(() => expect(onPublish).toHaveBeenCalledTimes(1));
  });

  it("restores focus on Cancel, Escape, outside click, and moves to a sensible element after publish disables trigger", async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      const [published, setPublished] = useState(false);
      return (
        <div>
          <button type="button">Run</button>
          <button type="button" disabled={published} onClick={() => setOpen(true)}>
            Open Publish
          </button>
          <PublishDialog
            open={open}
            hasWebhookTrigger={false}
            onClose={() => setOpen(false)}
            onPublish={async () => {
              setPublished(true);
              return { ok: true };
            }}
          />
        </div>
      );
    }

    render(<Harness />);
    const openBtn = screen.getByRole("button", { name: "Open Publish" }) as HTMLButtonElement;
    const runBtn = screen.getByRole("button", { name: "Run" }) as HTMLButtonElement;

    // 1. Cancel restores focus to trigger
    openBtn.focus();
    fireEvent.click(openBtn);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(openBtn));

    // 2. Escape restores focus to trigger
    openBtn.focus();
    fireEvent.click(openBtn);
    fireEvent.keyDown(screen.getByLabelText("What changed? (optional)"), { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(openBtn));

    // 3. Outside click restores focus to trigger
    openBtn.focus();
    fireEvent.click(openBtn);
    const backdrop = screen.getByRole("presentation");
    fireEvent.mouseDown(backdrop);
    await waitFor(() => expect(document.activeElement).toBe(openBtn));

    // 4. Successful publish disables trigger -> focus lands on remaining enabled button, never body
    openBtn.focus();
    fireEvent.click(openBtn);
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(openBtn.disabled).toBe(true));
    await waitFor(() => expect(document.activeElement).toBe(runBtn));
  });
});
