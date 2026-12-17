import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INVITE_STORAGE_KEY } from "@/lib/invite-token";
import { InviteAcceptView } from "./InviteAcceptView";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

const VALID_TOKEN = "B".repeat(43);

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/invite");
});

afterEach(cleanup);

describe("InviteAcceptView", () => {
  it("shows an error message for a missing or invalid hash", async () => {
    window.history.replaceState(null, "", "/invite#not-a-valid-token");

    render(<InviteAcceptView isSignedIn={false} acceptAction={async (prev) => prev} />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("This invitation link is not valid.");
    expect(window.location.hash).toBe("");
  });

  it("stores a valid token in sessionStorage when signed out and shows sign-in and sign-up links", async () => {
    window.history.replaceState(null, "", `/invite#${VALID_TOKEN}`);

    render(<InviteAcceptView isSignedIn={false} acceptAction={async (prev) => prev} />);

    const signInLink = await screen.findByRole("link", { name: "Sign in" });
    const signUpLink = screen.getByRole("link", { name: "Create an account" });

    expect(signInLink.getAttribute("href")).toBe("/login?next=%2Finvite");
    expect(signUpLink.getAttribute("href")).toBe("/signup?next=%2Finvite");
    expect(window.sessionStorage.getItem(INVITE_STORAGE_KEY)).toBe(VALID_TOKEN);
    expect(window.location.hash).toBe("");
  });

  it("stores a valid token in sessionStorage when signed in and shows Accept invitation", async () => {
    window.history.replaceState(null, "", `/invite#${VALID_TOKEN}`);

    render(
      <InviteAcceptView isSignedIn={true} displayName="Bob" acceptAction={async (prev) => prev} />,
    );

    expect(await screen.findByRole("button", { name: "Accept invitation" })).toBeDefined();
    expect(window.sessionStorage.getItem(INVITE_STORAGE_KEY)).toBe(VALID_TOKEN);
    expect(window.location.hash).toBe("");
  });

  it("displays 400, 403, and 409 states, clears sessionStorage on 400, and submits logout on 403", async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(INVITE_STORAGE_KEY, VALID_TOKEN);

    render(
      <InviteAcceptView
        isSignedIn={true}
        acceptAction={async (prev) => prev}
        initialState={{
          status: "invalid",
          message: "This invitation is invalid, already used or expired.",
          submissionId: 1,
        }}
      />,
    );
    expect(
      await screen.findByText("This invitation is invalid, already used or expired."),
    ).toBeDefined();
    await waitFor(() => expect(window.sessionStorage.getItem(INVITE_STORAGE_KEY)).toBeNull());

    cleanup();
    window.sessionStorage.setItem(INVITE_STORAGE_KEY, VALID_TOKEN);
    const logoutSpy = vi.fn();
    render(
      <InviteAcceptView
        isSignedIn={true}
        acceptAction={async (prev) => prev}
        logoutAction={logoutSpy}
        initialState={{
          status: "email_mismatch",
          message:
            "This invitation was sent to a different email address. Sign out and sign in with that address.",
          submissionId: 2,
        }}
      />,
    );
    expect(
      await screen.findByText(
        "This invitation was sent to a different email address. Sign out and sign in with that address.",
      ),
    ).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Log out" }));
    await waitFor(() => expect(logoutSpy).toHaveBeenCalledTimes(1));
    expect(window.sessionStorage.getItem(INVITE_STORAGE_KEY)).toBe(VALID_TOKEN);

    cleanup();
    render(
      <InviteAcceptView
        isSignedIn={true}
        acceptAction={async (prev) => prev}
        initialState={{
          status: "already_member",
          message: "You are already a member of this workspace.",
          workspaceSlug: "acme-ops",
          submissionId: 3,
        }}
      />,
    );
    expect(await screen.findByText("You are already a member of this workspace.")).toBeDefined();
    expect(screen.getByRole("link", { name: "Go to workspace" }).getAttribute("href")).toBe(
      "/w/acme-ops",
    );
  });
});
