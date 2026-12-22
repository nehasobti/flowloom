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

test("Phase 3 settings: configure Set/If/HTTP, rename steps, persist, run, and validate HTTP URL", async ({
  page,
}) => {
  const runId = `${Date.now()}`;
  const email = `settings-e2e-${runId}@example.com`;
  const workspaceName = `Settings Team ${runId}`;
  const errors: string[] = [];
  collectErrors(page, errors);

  await page.setViewportSize({ width: 1280, height: 800 });

  // 1. Sign up, create workspace, and create a BLANK workflow
  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Settings Owner");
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
  await createDialog.getByLabel(/Workflow name/).fill("Score routing");
  await createDialog.getByLabel(/Blank/).check();
  await createDialog.getByRole("button", { name: "Create workflow" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));

  // 2. Add Manual trigger -> Set -> If -> Set 2, Set 3
  await page.getByRole("button", { name: "Manual trigger", exact: true }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(1);

  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^Set\b/ })
    .first()
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);

  // Set shows "Needs setup" before filling
  await expect(nodeByName(page, "Set").getByText("Needs setup")).toBeVisible();
  const settingsPanel = page.getByRole("complementary", { name: "Step settings" });
  await expect(settingsPanel).toBeVisible();

  // Configure Set 1: click "+ Add value" and press Backspace while focus is on that button -> step stays
  const addValueButton = settingsPanel.getByRole("button", { name: "+ Add value" });
  await addValueButton.click();
  await addValueButton.focus();
  await page.keyboard.press("Backspace");
  await expect(page.locator(".react-flow__node")).toHaveCount(2);

  // Set key "score", type Number, invalid value "abc" -> "Needs setup" visible and Run disabled
  await settingsPanel.getByLabel("Value 1 key").fill("score");
  await settingsPanel.getByLabel("Value 1 type").selectOption("number");
  await settingsPanel.getByLabel("Value 1 value").fill("abc");
  await expect(settingsPanel.getByText("Enter a number")).toBeVisible();
  await expect(nodeByName(page, "Set").getByText("Needs setup")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeDisabled();

  // Fix value to 80 -> "Needs setup" gone and Run enabled
  await settingsPanel.getByLabel("Value 1 value").fill("80");
  await expect(nodeByName(page, "Set").getByText("Needs setup")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled({
    timeout: 10_000,
  });

  // Add If (auto-connects from Set)
  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^If\b/ })
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  await expect(nodeByName(page, "If").getByText("Needs setup")).toBeVisible();

  // Configure If: Field "score", "is greater than", 50 (Number)
  await settingsPanel.getByLabel("Field").fill("score");
  await settingsPanel.getByLabel("Condition").selectOption("greaterThan");
  await settingsPanel.getByLabel("Value type").selectOption("number");
  await settingsPanel.getByLabel("Value", { exact: true }).fill("50");
  await expect(nodeByName(page, "If").getByText("Needs setup")).toHaveCount(0);

  // Add Set 2 -> rename "High", value tier = "high"
  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^Set\b/ })
    .first()
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(4);

  const highName = settingsPanel.getByLabel("Name");
  await highName.fill("High");
  await highName.press("Enter");
  await expect(nodeByName(page, "High")).toBeVisible();
  await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
  await settingsPanel.getByLabel("Value 1 key").fill("tier");
  await settingsPanel.getByLabel("Value 1 value").fill("high");
  await expect(nodeByName(page, "High").getByText("Needs setup")).toHaveCount(0);

  // Select If and add Set 3 -> rename "Low", value tier = "low"
  await nodeByName(page, "If").click();
  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^Set\b/ })
    .first()
    .click();
  await expect(page.locator(".react-flow__node")).toHaveCount(5);

  const lowName = settingsPanel.getByLabel("Name");
  await lowName.fill("Low");
  await lowName.press("Enter");
  await expect(nodeByName(page, "Low")).toBeVisible();
  await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
  await settingsPanel.getByLabel("Value 1 key").fill("tier");
  await settingsPanel.getByLabel("Value 1 value").fill("low");
  await expect(nodeByName(page, "Low").getByText("Needs setup")).toHaveCount(0);

  // Close settings panel so the full canvas is easy to connect
  await settingsPanel.getByRole("button", { name: "Close step settings" }).click();
  await expect(settingsPanel).toHaveCount(0);
  await page.locator(".react-flow__controls-fitview").click();

  // Connect If true -> High and If false -> Low
  await connectHandles(
    page,
    nodeByName(page, "If").locator('.react-flow__handle[data-handleid="true"]'),
    nodeByName(page, "High").locator('.react-flow__handle[data-handleid="in"]'),
  );
  await connectHandles(
    page,
    nodeByName(page, "If").locator('.react-flow__handle[data-handleid="false"]'),
    nodeByName(page, "Low").locator('.react-flow__handle[data-handleid="in"]'),
  );
  await expect(page.locator(".react-flow__edge")).toHaveCount(4);
  await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 10_000 });
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 10_000 });

  // 3. Reload: settings and renamed nodes persisted
  await page.reload();
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  await expect(nodeByName(page, "High")).toBeVisible();
  await expect(nodeByName(page, "Low")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Ready");

  // 4. Press Run -> run succeeds, High ran, Low did not, and High's output contains tier "high"
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const runPopover = page.getByRole("dialog", { name: "Test data" });
  await expect(runPopover).toBeVisible();
  await runPopover.getByRole("button", { name: "Run" }).click();

  await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
  await expect(page.getByRole("status")).toHaveText("Succeeded", { timeout: 20_000 });
  await expect(nodeCardByName(page, "High")).toHaveAttribute("data-run-status", "succeeded");
  await expect(nodeCardByName(page, "Low")).toHaveAttribute("data-run-status", "not_run");

  const resultsPanel = page.getByRole("complementary", { name: "Run results" });
  await resultsPanel.getByRole("option", { name: /High/ }).click();
  const stepDetails = resultsPanel.getByRole("region", { name: "Selected step details" });
  await expect(stepDetails).toContainText('"tier"');
  await expect(stepDetails).toContainText('"high"');

  // 5. Close run, add an HTTP step, test invalid URL -> error + Run disabled, then fix URL -> error gone
  await page.getByRole("button", { name: "Close run" }).click();
  await expect(page).not.toHaveURL(/\?run=/);

  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^HTTP request\b/ })
    .click();

  const httpSettings = page.getByRole("complementary", { name: "Step settings" });
  await expect(httpSettings).toBeVisible();
  const urlInput = httpSettings.getByLabel("URL");
  await urlInput.fill("not a url");
  await expect(httpSettings.getByText("Enter a valid http or https URL")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeDisabled();

  await urlInput.fill("https://example.com");
  await expect(httpSettings.getByText("Enter a valid http or https URL")).toHaveCount(0);

  expect(errors).toEqual([]);
});
