import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { SignUpActionState } from "@/lib/auth-state";
import { SignUpForm } from "./SignUpForm";

afterEach(cleanup);

describe("SignUpForm", () => {
  it("renders labelled fields with autocomplete and displays field errors from action state", () => {
    render(
      <SignUpForm
        action={async (prev) => prev}
        next="/"
        initialState={{
          displayName: "",
          email: "bad-email",
          fieldErrors: {
            displayName: "Display name is required",
            email: "Enter a valid email address",
            password: "Password must be at least 12 characters",
          },
          submissionId: 1,
        }}
      />,
    );

    const nameInput = screen.getByLabelText("Display name");
    const emailInput = screen.getByLabelText("Email");
    const passwordInput = screen.getByLabelText("Password");

    expect(nameInput.getAttribute("autocomplete")).toBe("name");
    expect(emailInput.getAttribute("autocomplete")).toBe("email");
    expect(passwordInput.getAttribute("autocomplete")).toBe("new-password");

    expect(screen.getByText("Display name is required")).toBeDefined();
    expect(screen.getByText("Enter a valid email address")).toBeDefined();
    expect(screen.getByText("Password must be at least 12 characters")).toBeDefined();
    expect(nameInput.getAttribute("aria-invalid")).toBe("true");
    expect(emailInput.getAttribute("aria-invalid")).toBe("true");
    expect(passwordInput.getAttribute("aria-invalid")).toBe("true");
  });

  it("clears password, keeps displayName and email, and focuses first invalid field on error", async () => {
    const user = userEvent.setup();
    const conflictAction = async (
      prev: SignUpActionState,
      formData: FormData,
    ): Promise<SignUpActionState> => ({
      displayName: String(formData.get("displayName") ?? ""),
      email: String(formData.get("email") ?? ""),
      fieldErrors: {
        email: "An account with this email already exists",
      },
      submissionId: prev.submissionId + 1,
    });

    render(<SignUpForm action={conflictAction} next="/" />);

    const nameInput = screen.getByLabelText<HTMLInputElement>("Display name");
    const emailInput = screen.getByLabelText<HTMLInputElement>("Email");
    const passwordInput = screen.getByLabelText<HTMLInputElement>("Password");

    await user.type(nameInput, "Alice");
    await user.type(emailInput, "alice@example.com");
    await user.type(passwordInput, "super-secret-password");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByText("An account with this email already exists")).toBeDefined();
    expect(nameInput.value).toBe("Alice");
    expect(emailInput.value).toBe("alice@example.com");
    expect(passwordInput.value).toBe("");
    expect(document.activeElement).toBe(emailInput);
  });
});
