import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowsView } from "./WorkflowsView";

afterEach(cleanup);

const noopCreate = vi.fn(async (prev) => prev);

describe("WorkflowsView", () => {
  it("renders workflow rows with links and relative timestamps", () => {
    render(
      <WorkflowsView
        workspaceId="ws-1"
        workspaceSlug="acme"
        role="owner"
        workflows={[
          {
            id: "11111111-1111-4111-8111-111111111111",
            name: "Lead routing",
            updatedAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
          },
          {
            id: "22222222-2222-4222-8222-222222222222",
            name: "Nightly sync",
            updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
          },
        ]}
        createAction={noopCreate}
      />,
    );

    expect(screen.getByRole("heading", { name: "Workflows" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "New workflow" })).toBeTruthy();

    const firstLink = screen.getByRole("link", { name: /Lead routing/ });
    expect(firstLink.getAttribute("href")).toBe(
      "/w/acme/workflows/11111111-1111-4111-8111-111111111111",
    );
    expect(screen.getByText(/Updated 5 min ago/)).toBeTruthy();
    expect(screen.getByText(/Updated 2 hr ago/)).toBeTruthy();
  });

  it("renders empty state with New workflow button for editors", () => {
    render(
      <WorkflowsView
        workspaceId="ws-1"
        workspaceSlug="acme"
        role="editor"
        workflows={[]}
        createAction={noopCreate}
      />,
    );

    expect(screen.getByText("No workflows yet")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "New workflow" })).toHaveLength(2);
  });

  it("hides New workflow button for viewers", () => {
    render(
      <WorkflowsView
        workspaceId="ws-1"
        workspaceSlug="acme"
        role="viewer"
        workflows={[]}
        createAction={noopCreate}
      />,
    );

    expect(screen.getByText("No workflows yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New workflow" })).toBeNull();
  });
});
