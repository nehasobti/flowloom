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

test("Phase 4 expressions: resolve templates and typed expressions, fail on bad expression, and flag unclosed expression", async ({
  page,
}) => {
  const runId = `${Date.now()}`;
  const email = `expr-e2e-${runId}@example.com`;
  const workspaceName = `Expr Team ${runId}`;
  const errors: string[] = [];
  collectErrors(page, errors);

  await page.setViewportSize({ width: 1280, height: 800 });

  // 1. Sign up, create workspace, create blank workflow
  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Expr Owner");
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
  await createDialog.getByLabel(/Workflow name/).fill("Expression flow");
  await createDialog.getByLabel(/Blank/).check();
  await createDialog.getByRole("button", { name: "Create workflow" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));

  // 2. Build Webhook -> Set (greeting, double) -> If (double > 300) -> Big / Small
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
  await settingsPanel.getByLabel("Value 1 key").fill("greeting");
  await settingsPanel.getByLabel("Value 1 value").fill("Hi {{ $json.body.name }}");
  await expect(settingsPanel.getByLabel("Uses an expression")).toHaveCount(1);

  await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
  await settingsPanel.getByLabel("Value 2 key").fill("double");
  await settingsPanel.getByLabel("Value 2 value").fill("{{ $json.body.amount * 2 }}");
  await expect(settingsPanel.getByLabel("Uses an expression")).toHaveCount(2);

  // Add If (auto-connects from Set): Field "double", is greater than, Number 300
  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^If\b/ })
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  await settingsPanel.getByLabel("Field").fill("double");
  await settingsPanel.getByLabel("Condition").selectOption("greaterThan");
  await settingsPanel.getByLabel("Value type").selectOption("number");
  await settingsPanel.getByLabel("Value", { exact: true }).fill("300");

  // Add Set "Big"
  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^Set\b/ })
    .first()
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
  const bigName = settingsPanel.getByLabel("Name");
  await bigName.fill("Big");
  await bigName.press("Enter");
  await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
  await settingsPanel.getByLabel("Value 1 key").fill("size");
  await settingsPanel.getByLabel("Value 1 value").fill("big");

  // Select If and add Set "Small"
  await nodeByName(page, "If").click();
  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^Set\b/ })
    .first()
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  const smallName = settingsPanel.getByLabel("Name");
  await smallName.fill("Small");
  await smallName.press("Enter");
  await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
  await settingsPanel.getByLabel("Value 1 key").fill("size");
  await settingsPanel.getByLabel("Value 1 value").fill("small");

  // Connect If true -> Big and If false -> Small
  await settingsPanel.getByRole("button", { name: "Close step settings" }).click();
  await page.locator(".react-flow__controls-fitview").click();

  await connectHandles(
    page,
    nodeByName(page, "If").locator('.react-flow__handle[data-handleid="true"]'),
    nodeByName(page, "Big").locator('.react-flow__handle[data-handleid="in"]'),
  );
  await connectHandles(
    page,
    nodeByName(page, "If").locator('.react-flow__handle[data-handleid="false"]'),
    nodeByName(page, "Small").locator('.react-flow__handle[data-handleid="in"]'),
  );
  await expect(page.locator(".react-flow__edge")).toHaveCount(4);
  await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 10_000 });

  // 3. Run with {"name":"Dana","amount":250} -> Succeeded, Set output has greeting "Hi Dana" and double 500, Big ran
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const runPopover = page.getByRole("dialog", { name: "Test request body" });
  await expect(runPopover).toBeVisible();
  await runPopover.getByLabel("Test data JSON").fill('{"name":"Dana","amount":250}');
  await runPopover.getByRole("button", { name: "Run" }).click();

  await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
  await expect(page.getByRole("status")).toHaveText("Succeeded", { timeout: 20_000 });
  await expect(nodeCardByName(page, "Big")).toHaveAttribute("data-run-status", "succeeded");
  await expect(nodeCardByName(page, "Small")).toHaveAttribute("data-run-status", "not_run");

  const resultsPanel = page.getByRole("complementary", { name: "Run results" });
  await resultsPanel.getByRole("option", { name: /^Set\b/ }).click();
  const stepDetails = resultsPanel.getByRole("region", { name: "Selected step details" });
  await expect(stepDetails).toContainText('"Hi Dana"');
  await expect(stepDetails).toContainText("500");

  // 4. Close run, break Set greeting with a runtime error "{{ 1 / 0 }}", run -> fails at Set with values.greeting
  await page.getByRole("button", { name: "Close run" }).click();
  await expect(page).not.toHaveURL(/\?run=/);

  await nodeByName(page, "Set").click();
  await expect(settingsPanel).toBeVisible();
  await settingsPanel.getByLabel("Value 1 value").fill("{{ 1 / 0 }}");
  await expect(page.getByText("Saved")).toBeVisible({ timeout: 10_000 });

  await page.getByRole("button", { name: "Run", exact: true }).click();
  const runPopover2 = page.getByRole("dialog", { name: "Test request body" });
  await runPopover2.getByRole("button", { name: "Run" }).click();

  await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
  await expect(page.getByRole("status")).toHaveText("Failed", { timeout: 20_000 });
  await expect(nodeCardByName(page, "Set")).toHaveAttribute("data-run-status", "failed");
  await expect(resultsPanel).toContainText("values.greeting");

  // 5. Close run, type unclosed "Hi {{ $json.x" -> shows "Close the expression with }}" and "Needs setup"
  await page.getByRole("button", { name: "Close run" }).click();
  await expect(page).not.toHaveURL(/\?run=/);

  await nodeByName(page, "Set").click();
  await expect(settingsPanel).toBeVisible();
  await settingsPanel.getByLabel("Value 1 value").fill("Hi {{ $json.x");
  await expect(settingsPanel.getByText("Close the expression with }}")).toBeVisible();
  await expect(nodeByName(page, "Set").getByText("Needs setup")).toBeVisible();

  expect(errors).toEqual([]);
});
