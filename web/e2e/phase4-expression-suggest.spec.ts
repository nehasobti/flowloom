import { expect, test, type Locator, type Page } from "@playwright/test";

const TEST_PASSWORD = "e2e-test-password-not-a-secret-123";
const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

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

test("Phase 4 expression suggestions: functions, $json fields from run, $node step names, Esc close, and re-run", async ({
  page,
}) => {
  const runId = `${Date.now()}`;
  const email = `suggest-e2e-${runId}@example.com`;
  const workspaceName = `Suggest Team ${runId}`;
  const errors: string[] = [];
  collectErrors(page, errors);

  await page.setViewportSize({ width: 1280, height: 800 });

  // 1. Sign up, create workspace, create blank workflow
  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Suggest Owner");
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
  await createDialog.getByLabel(/Workflow name/).fill("Autocomplete flow");
  await createDialog.getByLabel(/Blank/).check();
  await createDialog.getByRole("button", { name: "Create workflow" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));

  // 2. Build Manual trigger -> Set and run once with sample data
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
  await settingsPanel.getByLabel("Value 1 value").fill("initial");
  await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 10_000 });

  await page.getByRole("button", { name: "Run", exact: true }).click();
  const runPopover = page.getByRole("dialog", { name: "Test data" });
  await expect(runPopover).toBeVisible();
  await runPopover.getByLabel("Test data JSON").fill('{"name":"Dana","customer":{"city":"Pune"}}');
  await runPopover.getByRole("button", { name: "Run" }).click();

  await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
  await expect(page.getByRole("status")).toHaveText("Succeeded", { timeout: 20_000 });

  // Close run panel to edit Set while keeping the run's sample data active in the editor
  await page.getByRole("button", { name: "Close run" }).click();
  await expect(page).not.toHaveURL(/\?run=/);

  await nodeByName(page, "Set").click();
  await expect(settingsPanel).toBeVisible();

  // 3. Type "Hi {{ up" -> listbox shows "upper" -> Enter -> "Hi {{ upper() }}" with cursor between ( )
  const value1 = settingsPanel.getByLabel("Value 1 value");
  await value1.click();
  await value1.fill("");
  await value1.pressSequentially("Hi {{ up");

  const suggestList = settingsPanel.getByRole("listbox", { name: "Expression suggestions" });
  await expect(suggestList).toBeVisible();
  const fnListText = (await suggestList.textContent()) ?? "";
  expect(fnListText).toContain("upper");
  expect(fnListText).not.toMatch(UUID_PATTERN);

  await value1.press("Enter");
  await expect(value1).toHaveValue("Hi {{ upper() }}");

  // 4. Type "$json." -> listbox shows name and customer -> pick name -> "Hi {{ upper($json.name) }}"
  await page.keyboard.type("$json.");
  await expect(suggestList).toBeVisible();
  const fieldListText = (await suggestList.textContent()) ?? "";
  expect(fieldListText).toContain("name");
  expect(fieldListText).toContain("customer");
  expect(fieldListText).not.toMatch(UUID_PATTERN);

  await suggestList.getByRole("option", { name: /^name\b/ }).click();
  await expect(value1).toHaveValue("Hi {{ upper($json.name) }}");

  // 5. Second value: type '{{ $node["' -> shows "Manual trigger" -> Enter -> '{{ $node["Manual trigger"] }}'
  await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
  await settingsPanel.getByLabel("Value 2 key").fill("source");
  const value2 = settingsPanel.getByLabel("Value 2 value");
  await value2.click();
  await value2.pressSequentially('{{ $node["');

  await expect(suggestList).toBeVisible();
  const nodeListText = (await suggestList.textContent()) ?? "";
  expect(nodeListText).toContain("Manual trigger");
  expect(nodeListText).not.toMatch(UUID_PATTERN);

  await value2.press("Enter");
  await expect(value2).toHaveValue('{{ $node["Manual trigger"] }}');

  // 6. Esc closes the suggestion list
  await value2.click();
  await value2.fill("");
  await value2.pressSequentially("{{ ");
  await expect(suggestList).toBeVisible();
  await value2.press("Escape");
  await expect(suggestList).toHaveCount(0);

  // Restore valid value2 so workflow is Ready
  await value2.fill('{{ $node["Manual trigger"].json.customer.city }}');
  await expect(page.getByText("Saved")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 10_000 });

  // 7. Run again -> output has "Hi DANA"
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const runPopover2 = page.getByRole("dialog", { name: "Test data" });
  await runPopover2.getByRole("button", { name: "Run" }).click();

  await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
  await expect(page.getByRole("status")).toHaveText("Succeeded", { timeout: 20_000 });

  const resultsPanel = page.getByRole("complementary", { name: "Run results" });
  await resultsPanel.getByRole("option", { name: /^Set\b/ }).click();
  const stepDetails = resultsPanel.getByRole("region", { name: "Selected step details" });
  await expect(stepDetails).toContainText('"Hi DANA"');

  expect(errors).toEqual([]);
});
