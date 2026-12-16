import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { LoginActionState } from "@/lib/auth-state";
import { LoginForm } from "./LoginForm";

afterEach(cleanup);

describe("LoginForm", () => {
  it("renders labelled email and password inputs with autocomplete and signup link keeping next", () => {
    render(<LoginForm action={async (prev) => prev} next="/workspaces/123" />);

    const emailInput = screen.getByLabelText("Email");
    const passwordInput = screen.getByLabelText("Password");
    expect(emailInput.getAttribute("autocomplete")).toBe("email");
    expect(passwordInput.getAttribute("autocomplete")).toBe("current-password");

    const signupLink = screen.getByRole("link", { name: "Create one" });
    expect(signupLink.getAttribute("href")).toBe("/signup?next=%2Fworkspaces%2F123");
  });

  it("shows form error, keeps email, clears password, and focuses email after a failed submit", async () => {
    const user = userEvent.setup();
    const failingAction = async (
      prev: LoginActionState,
      formData: FormData,
    ): Promise<LoginActionState> => ({
      email: String(formData.get("email") ?? ""),
      formError: "Email or password is incorrect",
      submissionId: prev.submissionId + 1,
    });

    render(<LoginForm action={failingAction} next="/" />);

    const emailInput = screen.getByLabelText<HTMLInputElement>("Email");
    const passwordInput = screen.getByLabelText<HTMLInputElement>("Password");

    await user.type(emailInput, "alice@example.com");
    await user.type(passwordInput, "wrong-password-123");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Email or password is incorrect");
    expect(emailInput.value).toBe("alice@example.com");
    expect(passwordInput.value).toBe("");
    expect(document.activeElement).toBe(emailInput);
  });
});
