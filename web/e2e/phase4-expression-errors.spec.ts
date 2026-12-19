import { expect, test, type Locator, type Page } from "@playwright/test";

const TEST_PASSWORD = "e2e-test-password-not-a-secret-123";
const API_BASE_URL = process.env.FLOWLOOM_API_URL ?? "http://localhost:8080";

function collectErrors(page: Page, errors: string[]): void {
  page.on("pageerror", (error) => {
    errors.push(`[pageerror] ${error.message}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(`[console.error] ${message.text()}`);
    }
  });
}

function nodeByName(page: Page, name: string): Locator {
  return page
    .locator(".react-flow__node")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();
}

test("Phase 4 expression errors: live check underlines mistake while typing, fixing enables run, and server save check blocks run", async ({
  page,
  request,
}) => {
  const runId = `${Date.now()}`;
  const email = `expr-err-e2e-${runId}@example.com`;
  const workspaceName = `Expr Err Team ${runId}`;
  const errors: string[] = [];
  collectErrors(page, errors);

  await page.setViewportSize({ width: 1280, height: 800 });

  // 1. Sign up, create workspace, create blank workflow
  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Expr Err Owner");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();
  await page.getByLabel("Workspace name").fill(workspaceName);
  const slug = await page.getByLabel("Slug").inputValue();
  await page.getByRole("button", { name: "Create workspace" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));
  await page.getByRole("button", { name: "New workflow" }).first().click();
  const createDialog = page.getByRole("dialog");
  await createDialog.getByLabel(/Workflow name/).fill("Live expression check");
  await createDialog.getByLabel(/Blank/).check();
  await createDialog.getByRole("button", { name: "Create workflow" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));
  const workflowId = page.url().split("/workflows/")[1]!;

  // 2. Manual trigger -> Set with bad expression "Hi {{ $json. }}"
  await page.getByRole("button", { name: "Manual trigger", exact: true }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(1);

  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^Set\b/ })
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);

  const settingsPanel = page.getByRole("complementary", { name: "Step settings" });
  await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
  await settingsPanel.getByLabel("Value 1 key").fill("greeting");
  const valueInput = settingsPanel.getByLabel("Value 1 value");
  await valueInput.fill("Hi {{ $json. }}");

  // Within 2s the expression hint appears with underlined/caret error inside {{ }}, Needs setup shows, Run disabled
  const hint = settingsPanel.locator('[role="alert"]').filter({ hasText: "Hi {{ $json. }}" });
  await expect(hint).toBeVisible({ timeout: 2_000 });
  const hasMarkOrCaret = await hint.locator('mark, [aria-hidden="true"]').count();
  expect(hasMarkOrCaret).toBeGreaterThan(0);
  await expect(valueInput).toHaveAttribute("aria-invalid", "true");
  await expect(nodeByName(page, "Set").getByText("Needs setup")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeDisabled();

  // 3. Fix to "Hi {{ $json.name }}" -> hint gone, Run enabled, run succeeds with "Hi Dana"
  await valueInput.fill("Hi {{ $json.name }}");
  await expect(hint).toHaveCount(0, { timeout: 2_000 });
  await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled();

  await page.getByRole("button", { name: "Run", exact: true }).click();
  const runPopover = page.getByRole("dialog", { name: "Test data" });
  await expect(runPopover).toBeVisible();
  await runPopover.getByLabel("Test data JSON").fill('{"name":"Dana"}');
  await runPopover.getByRole("button", { name: "Run" }).click();

  await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
  await expect(page.getByRole("status")).toHaveText("Succeeded", { timeout: 20_000 });

  const resultsPanel = page.getByRole("complementary", { name: "Run results" });
  await resultsPanel.getByRole("option", { name: /^Set\b/ }).click();
  const stepDetails = resultsPanel.getByRole("region", { name: "Selected step details" });
  await expect(stepDetails).toContainText('"Hi Dana"');

  // Close run view
  await page.getByRole("button", { name: "Close run" }).click();
  await expect(page).not.toHaveURL(/\?run=/);

  // 4. Server check: PUT draft via API with "{{ 1 + }}" -> response errors include EXPRESSION_INVALID
  const browserCookies = await page.context().cookies();
  const accessToken = browserCookies.find((c) => c.name === "fl_at")?.value;
  expect(accessToken).toBeTruthy();

  const wsResp = await request.get(`${API_BASE_URL}/api/v1/workspaces`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  expect(wsResp.status()).toBe(200);
  const wsBody = (await wsResp.json()) as { items: Array<{ id: string; slug: string }> };
  const workspaceId = wsBody.items.find((w) => w.slug === slug)?.id;
  expect(workspaceId).toBeTruthy();

  const wfResp = await request.get(
    `${API_BASE_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  expect(wfResp.status()).toBe(200);
  const currentWf = (await wfResp.json()) as {
    name: string;
    revision: number;
    graph: {
      nodes: Array<{
        id: string;
        type: string;
        name: string;
        parameters: Record<string, unknown>;
        position: { x: number; y: number };
      }>;
      edges: Array<{ source: string; sourceOutput: string; target: string }>;
    };
  };

  const brokenGraph = {
    ...currentWf.graph,
    nodes: currentWf.graph.nodes.map((node) =>
      node.type === "set"
        ? { ...node, parameters: { values: { greeting: "{{ 1 + }}" }, keepInput: true } }
        : node,
    ),
  };

  const putResp = await request.put(
    `${API_BASE_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      data: {
        name: currentWf.name,
        revision: currentWf.revision,
        graph: brokenGraph,
      },
    },
  );
  expect(putResp.status()).toBe(200);
  const savedWf = (await putResp.json()) as {
    errors: Array<{ code: string; nodeId: string | null; message: string }>;
  };
  expect(savedWf.errors.some((e) => e.code.toLowerCase() === "expression_invalid")).toBe(true);

  // Reload canvas -> problems list shows the Set step's expression problem and Run is disabled
  await page.reload();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeDisabled();

  await page.getByRole("button", { name: /problem/i }).click();
  const problemsDialog = page.getByRole("dialog", { name: "Workflow problems" });
  await expect(problemsDialog).toBeVisible();
  await expect(problemsDialog).toContainText("Set: expression problem");

  expect(errors).toEqual([]);
});
