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

test("Phase 4 type check: closed Set fields, wrong function arg, unknown step, typo suggestion, Any after Manual trigger, and server save check", async ({
  page,
  request,
}) => {
  const runId = `${Date.now()}`;
  const email = `typecheck-e2e-${runId}@example.com`;
  const workspaceName = `TypeCheck Team ${runId}`;
  const errors: string[] = [];
  collectErrors(page, errors);

  await page.setViewportSize({ width: 1280, height: 800 });

  // 1. Sign up, create workspace, create blank workflow
  await page.goto("/signup");
  await page.getByLabel("Display name").fill("TypeCheck Owner");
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
  await createDialog.getByLabel(/Workflow name/).fill("Type check flow");
  await createDialog.getByLabel(/Blank/).check();
  await createDialog.getByRole("button", { name: "Create workflow" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));
  const workflowId = page.url().split("/workflows/")[1]!;

  // 2. Manual trigger -> Set "Order" (keepInput OFF, total = Number 5) -> Set "Reply"
  await page.getByRole("button", { name: "Manual trigger", exact: true }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(1);

  const settingsPanel = page.getByRole("complementary", { name: "Step settings" });

  // Add Set "Order" (auto-connects from Manual trigger)
  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^Set\b/ })
    .first()
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);

  const orderName = settingsPanel.getByLabel("Name");
  await orderName.fill("Order");
  await orderName.press("Enter");
  await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
  await settingsPanel.getByLabel("Value 1 key").fill("total");
  await settingsPanel.getByLabel("Value 1 type").selectOption("number");
  await settingsPanel.getByLabel("Value 1 value").fill("5");
  await settingsPanel.getByLabel("Keep the incoming data").uncheck();

  // Add Set "Reply" (auto-connects from Order)
  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^Set\b/ })
    .first()
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(3);

  const replyName = settingsPanel.getByLabel("Name");
  await replyName.fill("Reply");
  await replyName.press("Enter");
  await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
  await settingsPanel.getByLabel("Value 1 key").fill("result");
  const replyValue = settingsPanel.getByLabel("Value 1 value");

  // 3. "{{ $json.totl }}" -> hint "Field 'totl' does not exist" with <mark> on "totl", Needs setup, Run disabled
  await replyValue.fill("{{ $json.totl }}");
  const hint = settingsPanel
    .locator('[role="alert"]')
    .filter({ hasText: "Field 'totl' does not exist" });
  await expect(hint).toBeVisible({ timeout: 2_000 });
  await expect(hint.locator("mark")).toHaveText("totl");
  await expect(nodeByName(page, "Reply").getByText("Needs setup")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeDisabled();

  // 4. Fix to "{{ $json.total * 2 }}" -> no hint, Run works, output 10
  await replyValue.fill("{{ $json.total * 2 }}");
  await expect(hint).toHaveCount(0, { timeout: 2_000 });
  await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled();

  await page.getByRole("button", { name: "Run", exact: true }).click();
  const runPopover = page.getByRole("dialog", { name: "Test data" });
  await expect(runPopover).toBeVisible();
  await runPopover.getByLabel("Test data JSON").fill("{}");
  await runPopover.getByRole("button", { name: "Run" }).click();

  await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
  await expect(page.getByRole("status")).toHaveText("Succeeded", { timeout: 20_000 });
  const resultsPanel = page.getByRole("complementary", { name: "Run results" });
  await resultsPanel.getByRole("option", { name: /^Reply\b/ }).click();
  await expect(resultsPanel.getByRole("region", { name: "Selected step details" })).toContainText(
    "10",
  );

  // Close run and test wrong arg type, unknown step, and unknown function typo
  await page.getByRole("button", { name: "Close run" }).click();
  await expect(page).not.toHaveURL(/\?run=/);
  await nodeByName(page, "Reply").click();
  await expect(settingsPanel).toBeVisible();

  await replyValue.fill("{{ upper($json.total) }}");
  await expect(
    settingsPanel.locator('[role="alert"]').filter({ hasText: "expects text" }),
  ).toBeVisible({ timeout: 2_000 });

  await replyValue.fill('{{ $node["Nope"].json.x }}');
  await expect(
    settingsPanel.locator('[role="alert"]').filter({ hasText: "No step named" }),
  ).toBeVisible({ timeout: 2_000 });

  await replyValue.fill('{{ uper("a") }}');
  await expect(
    settingsPanel.locator('[role="alert"]').filter({ hasText: "Did you mean 'upper'" }),
  ).toBeVisible({ timeout: 2_000 });

  // Restore Reply to valid before checking Order (directly after Manual trigger -> Any)
  await replyValue.fill("{{ $json.total * 2 }}");
  await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 10_000 });

  await nodeByName(page, "Order").click();
  await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
  await settingsPanel.getByLabel("Value 2 key").fill("extra");
  await settingsPanel.getByLabel("Value 2 value").fill("{{ $json.anything }}");
  await expect(page.getByText("Saved")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 5_000 });
  await expect(settingsPanel.locator('[role="alert"]')).toHaveCount(0);

  // 5. Server check: PUT a draft with Reply = "{{ $json.totl }}" -> errors include EXPRESSION_TYPE_ERROR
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
      node.name === "Reply"
        ? { ...node, parameters: { values: { result: "{{ $json.totl }}" }, keepInput: true } }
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
  expect(savedWf.errors.some((e) => e.code.toLowerCase() === "expression_type_error")).toBe(true);

  // Reload -> problems list shows it, Run disabled
  await page.reload();
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeDisabled();

  await page.getByRole("button", { name: /problem/i }).click();
  const problemsDialog = page.getByRole("dialog", { name: "Workflow problems" });
  await expect(problemsDialog).toBeVisible();
  await expect(problemsDialog).toContainText("Reply: expression problem");
  await expect(problemsDialog).toContainText("Field 'totl' does not exist");

  expect(errors).toEqual([]);
});
