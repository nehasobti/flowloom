import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { CreateWorkspaceForm } from "./CreateWorkspaceForm";

afterEach(cleanup);

describe("CreateWorkspaceForm", () => {
  it("suggests slug from name until the user edits the slug field", async () => {
    const user = userEvent.setup();
    render(<CreateWorkspaceForm action={async (prev) => prev} heading="Create workspace" />);

    const nameInput = screen.getByLabelText<HTMLInputElement>("Workspace name");
    const slugInput = screen.getByLabelText<HTMLInputElement>("Slug");

    await user.type(nameInput, "Acme Ops");
    expect(slugInput.value).toBe("acme-ops");

    await user.clear(slugInput);
    await user.type(slugInput, "custom-team");
    await user.type(nameInput, " Updated");
    expect(slugInput.value).toBe("custom-team");
  });

  it("shows field errors and the 409 slug conflict message from action state", () => {
    render(
      <CreateWorkspaceForm
        action={async (prev) => prev}
        heading="Create workspace"
        initialState={{
          name: "Acme Ops",
          slug: "acme-ops",
          fieldErrors: {
            name: "Name is too short",
            slug: "This slug is already taken",
          },
          submissionId: 1,
        }}
      />,
    );

    expect(screen.getByText("Name is too short")).toBeDefined();
    expect(screen.getByText("This slug is already taken")).toBeDefined();
    expect(screen.getByLabelText("Slug").getAttribute("aria-invalid")).toBe("true");
  });
});
