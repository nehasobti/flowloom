import { expect, test, type Locator, type Page } from "@playwright/test";

const TEST_PASSWORD = "e2e-test-password-not-a-secret-123";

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

function nodeCardByName(page: Page, name: string): Locator {
  return page
    .locator(".react-flow__node [data-node-type]")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();
}

async function connectHandles(
  page: Page,
  sourceHandle: Locator,
  targetHandle: Locator,
): Promise<void> {
  const srcBox = await sourceHandle.boundingBox();
  const dstBox = await targetHandle.boundingBox();
  expect(srcBox).not.toBeNull();
  expect(dstBox).not.toBeNull();

  await page.mouse.move(srcBox!.x + srcBox!.width / 2, srcBox!.y + srcBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(dstBox!.x + dstBox!.width / 2, dstBox!.y + dstBox!.height / 2, {
    steps: 12,
  });
  await page.mouse.up();
}

test("Phase 3 webhook: build Webhook -> Set -> If -> (VIP, Standard), test-run from UI, live POST, reload hidden, and rotate", async ({
  page,
  request,
}) => {
  const runId = `${Date.now()}`;
  const email = `webhook-e2e-${runId}@example.com`;
  const workspaceName = `Webhook Team ${runId}`;
  const errors: string[] = [];
  collectErrors(page, errors);

  await page.setViewportSize({ width: 1280, height: 800 });

  // 1. Sign up, create workspace, create blank workflow
  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Webhook Owner");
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
  await createDialog.getByLabel(/Workflow name/).fill("Webhook routing");
  await createDialog.getByLabel(/Blank/).check();
  await createDialog.getByRole("button", { name: "Create workflow" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));

  // 2. Build Webhook -> Set (tier = "vip") -> If (body.amount > 100) -> true: VIP / false: Standard
  await page.getByRole("button", { name: "Webhook trigger", exact: true }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(1);

  const settingsPanel = page.getByRole("complementary", { name: "Step settings" });

  // Add Set (auto-connects from Webhook)
  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^Set\b/ })
    .first()
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
  await settingsPanel.getByLabel("Value 1 key").fill("tier");
  await settingsPanel.getByLabel("Value 1 value").fill("vip");

  // Add If (auto-connects from Set): Field "body.amount", is greater than, Number 100
  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^If\b/ })
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  await settingsPanel.getByLabel("Field").fill("body.amount");
  await settingsPanel.getByLabel("Condition").selectOption("greaterThan");
  await settingsPanel.getByLabel("Value type").selectOption("number");
  await settingsPanel.getByLabel("Value", { exact: true }).fill("100");

  // Add Set "VIP"
  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^Set\b/ })
    .first()
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
  const vipName = settingsPanel.getByLabel("Name");
  await vipName.fill("VIP");
  await vipName.press("Enter");
  await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
  await settingsPanel.getByLabel("Value 1 key").fill("bucket");
  await settingsPanel.getByLabel("Value 1 value").fill("vip");

  // Select If and add Set "Standard"
  await nodeByName(page, "If").click();
  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^Set\b/ })
    .first()
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  const stdName = settingsPanel.getByLabel("Name");
  await stdName.fill("Standard");
  await stdName.press("Enter");
  await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
  await settingsPanel.getByLabel("Value 1 key").fill("bucket");
  await settingsPanel.getByLabel("Value 1 value").fill("standard");

  // Close settings panel, fit view, connect If true -> VIP and If false -> Standard
  await settingsPanel.getByRole("button", { name: "Close step settings" }).click();
  await page.locator(".react-flow__controls-fitview").click();

  await connectHandles(
    page,
    nodeByName(page, "If").locator('.react-flow__handle[data-handleid="true"]'),
    nodeByName(page, "VIP").locator('.react-flow__handle[data-handleid="in"]'),
  );
  await connectHandles(
    page,
    nodeByName(page, "If").locator('.react-flow__handle[data-handleid="false"]'),
    nodeByName(page, "Standard").locator('.react-flow__handle[data-handleid="in"]'),
  );
  await expect(page.locator(".react-flow__edge")).toHaveCount(4);
  await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 10_000 });

  // 3. (1) Run from UI with {"amount": 250} -> Succeeded, VIP ran, Standard did not
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const runPopover = page.getByRole("dialog", { name: "Test request body" });
  await expect(runPopover).toBeVisible();
  await runPopover.getByLabel("Test data JSON").fill('{"amount": 250}');
  await runPopover.getByRole("button", { name: "Run" }).click();

  await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
  await expect(page.getByRole("status")).toHaveText("Succeeded", { timeout: 20_000 });
  await expect(nodeCardByName(page, "VIP")).toHaveAttribute("data-run-status", "succeeded");
  await expect(nodeCardByName(page, "Standard")).toHaveAttribute("data-run-status", "not_run");

  // Close run view
  await page.getByRole("button", { name: "Close run" }).click();
  await expect(page).not.toHaveURL(/\?run=/);

  // 4. (2) Select Webhook step -> Create web address -> URL visible + Copy button
  await nodeByName(page, "Webhook").click();
  await expect(settingsPanel).toBeVisible();
  await settingsPanel.getByRole("button", { name: "Create web address" }).click();

  const urlInput = settingsPanel.getByLabel("Web address");
  await expect(urlInput).toBeVisible({ timeout: 10_000 });
  await expect(settingsPanel.getByRole("button", { name: "Copy" })).toBeVisible();
  const firstHookUrl = await urlInput.inputValue();
  expect(firstHookUrl.includes("/api/v1/hooks/")).toBe(true);

  // Publish the workflow so the live webhook address works
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const publishDialog = page.getByRole("dialog", { name: "Publish workflow" });
  await expect(publishDialog).toBeVisible();
  await publishDialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(publishDialog).toBeHidden({ timeout: 10_000 });
  await expect(page.getByText("Version 1 live", { exact: true })).toBeVisible();

  // POST {"amount": 50} to that URL -> 202 -> open Runs dropdown, newest run Succeeded and Standard ran
  const hookResp1 = await request.post(firstHookUrl, {
    data: { amount: 50 },
    headers: { "Content-Type": "application/json" },
  });
  expect(hookResp1.status()).toBe(202);

  // Wait for the newest run to appear in Runs dropdown and open it
  await expect(async () => {
    await page.getByRole("button", { name: /Runs/ }).click();
    const menu = page.getByRole("menu", { name: "Recent runs" });
    const count = await menu.getByRole("menuitem").count();
    if (count < 2) {
      await page.keyboard.press("Escape");
    }
    expect(count).toBeGreaterThanOrEqual(2);
  }).toPass({ timeout: 10_000 });

  await page.getByRole("menu", { name: "Recent runs" }).getByRole("menuitem").first().click();
  await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
  await expect(
    page
      .getByRole("complementary", { name: "Run results" })
      .getByText("Succeeded", { exact: true })
      .first(),
  ).toBeVisible({ timeout: 20_000 });
  await expect(nodeCardByName(page, "Standard")).toHaveAttribute("data-run-status", "succeeded");
  await expect(nodeCardByName(page, "VIP")).toHaveAttribute("data-run-status", "not_run");

  // 5. (3) Close run, reload -> Webhook panel says address exists and hides it
  await page.getByRole("button", { name: "Close run" }).click();
  await page.reload();
  await expect(page.locator(".react-flow__node")).toHaveCount(5);

  await nodeByName(page, "Webhook").click();
  await expect(settingsPanel.getByText(/It is hidden for safety/)).toBeVisible({ timeout: 10_000 });
  await expect(settingsPanel.getByLabel("Web address")).toHaveCount(0);

  // 6. (4) Get a new address (confirm) -> OLD url returns 404, NEW url returns 202
  await settingsPanel.getByRole("button", { name: "Get a new address" }).click();
  await expect(
    settingsPanel.getByText("The old address will stop working. Continue?"),
  ).toBeVisible();
  await settingsPanel.getByRole("button", { name: "Continue" }).click();

  const newUrlInput = settingsPanel.getByLabel("Web address");
  await expect(newUrlInput).toBeVisible({ timeout: 10_000 });
  const secondHookUrl = await newUrlInput.inputValue();
  expect(secondHookUrl !== firstHookUrl).toBe(true);

  const oldResp = await request.post(firstHookUrl, {
    data: { amount: 50 },
    headers: { "Content-Type": "application/json" },
  });
  expect(oldResp.status()).toBe(404);

  const newResp = await request.post(secondHookUrl, {
    data: { amount: 50 },
    headers: { "Content-Type": "application/json" },
  });
  expect(newResp.status()).toBe(202);

  expect(errors).toEqual([]);
});
