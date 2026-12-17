import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { InviteMemberActionState } from "@/lib/workspace-types";
import { InviteMemberForm } from "./InviteMemberForm";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("InviteMemberForm", () => {
  it("hides the form for editor and viewer roles and shows it for owner and admin", () => {
    const noopAction = async (prev: InviteMemberActionState) => prev;

    const { rerender } = render(
      <InviteMemberForm workspaceId="ws-1" currentRole="editor" action={noopAction} />,
    );
    expect(screen.queryByRole("heading", { name: "Invite a member" })).toBeNull();

    rerender(<InviteMemberForm workspaceId="ws-1" currentRole="viewer" action={noopAction} />);
    expect(screen.queryByRole("heading", { name: "Invite a member" })).toBeNull();

    rerender(<InviteMemberForm workspaceId="ws-1" currentRole="admin" action={noopAction} />);
    expect(screen.getByRole("heading", { name: "Invite a member" })).toBeDefined();

    rerender(<InviteMemberForm workspaceId="ws-1" currentRole="owner" action={noopAction} />);
    expect(screen.getByRole("heading", { name: "Invite a member" })).toBeDefined();
  });

  it("shows the invitation link with token after '#' and a Copy button on success", async () => {
    const user = userEvent.setup();
    const token = "A".repeat(43);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    const successAction = async (
      prev: InviteMemberActionState,
    ): Promise<InviteMemberActionState> => ({
      email: "",
      role: "editor",
      fieldErrors: {},
      created: {
        id: "inv-1",
        email: "bob@example.com",
        role: "editor",
        expiresAt: "2026-12-23T12:00:00Z",
        token,
      },
      submissionId: prev.submissionId + 1,
    });

    render(<InviteMemberForm workspaceId="ws-1" currentRole="owner" action={successAction} />);

    await user.type(screen.getByLabelText("Email"), "bob@example.com");
    await user.click(screen.getByRole("button", { name: "Create invitation link" }));

    const linkInput = await screen.findByLabelText<HTMLInputElement>("Invitation link");
    expect(linkInput.readOnly).toBe(true);
    expect(linkInput.value).toBe(`${window.location.origin}/invite#${token}`);
    expect(
      screen.getByText(
        "This link works once and expires on 2026-12-23. Anyone with the link can see it was meant for bob@example.com.",
      ),
    ).toBeDefined();

    const copyButton = screen.getByRole("button", { name: "Copy" });
    await user.click(copyButton);
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/invite#${token}`);
    expect(screen.getByRole("button", { name: "Copied" })).toBeDefined();
  });
});
