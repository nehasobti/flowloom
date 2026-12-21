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

test("Phase 4 expression preview: no-run hint, ok/typed/error previews, syntax priority, and .json suggestion after step name", async ({
  page,
}) => {
  const runId = `${Date.now()}`;
  const email = `preview-e2e-${runId}@example.com`;
  const workspaceName = `Preview Team ${runId}`;
  const errors: string[] = [];
  collectErrors(page, errors);

  await page.setViewportSize({ width: 1280, height: 800 });

  // 1. Sign up, create workspace, create blank workflow
  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Preview Owner");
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
  await createDialog.getByLabel(/Workflow name/).fill("Preview flow");
  await createDialog.getByLabel(/Blank/).check();
  await createDialog.getByRole("button", { name: "Create workflow" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));

  // 2. Manual trigger -> Set; before any run, value shows "Run once to see a preview"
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
  const value1 = settingsPanel.getByLabel("Value 1 value");
  await value1.fill("Hi {{ $json.name }}");

  await expect(settingsPanel.getByText("Run once to see a preview")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 10_000 });

  // 3. Run with {"name":"Dana","amount":250}, close run view, reopen Set -> "Preview: Hi Dana"
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const runPopover = page.getByRole("dialog", { name: "Test data" });
  await expect(runPopover).toBeVisible();
  await runPopover.getByLabel("Test data JSON").fill('{"name":"Dana","amount":250}');
  await runPopover.getByRole("button", { name: "Run" }).click();

  await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
  await expect(page.getByRole("status")).toHaveText("Succeeded", { timeout: 20_000 });

  await page.getByRole("button", { name: "Close run" }).click();
  await expect(page).not.toHaveURL(/\?run=/);

  await nodeByName(page, "Set").click();
  await expect(settingsPanel).toBeVisible();

  const previewLine = settingsPanel.locator('[aria-live="polite"]').first();
  await expect(previewLine).toHaveText("Preview: Hi Dana", { timeout: 3_000 });
  expect((await previewLine.textContent()) ?? "").not.toMatch(UUID_PATTERN);

  // 4. Whole-field number -> "Preview: 500"
  await value1.fill("{{ $json.amount * 2 }}");
  await expect(previewLine).toHaveText("Preview: 500", { timeout: 3_000 });
  expect((await previewLine.textContent()) ?? "").not.toMatch(UUID_PATTERN);

  // 5. Eval error -> "Preview error:" containing "values.greeting"
  await value1.fill("{{ $json.name * 2 }}");
  await expect(previewLine).toContainText("Preview error:", { timeout: 3_000 });
  await expect(previewLine).toContainText("values.greeting");
  expect((await previewLine.textContent()) ?? "").not.toMatch(UUID_PATTERN);

  // 6. Syntax error -> syntax hint shows, no preview
  await value1.fill("{{ $json. }}");
  await expect(
    settingsPanel.locator('[role="alert"]').filter({ hasText: "{{ $json. }}" }),
  ).toBeVisible({
    timeout: 3_000,
  });
  await expect(settingsPanel.locator('[aria-live="polite"]')).toHaveCount(0);

  // 7. Insert step name via suggestions -> next suggestion list shows ".json"
  await value1.click();
  await value1.fill("");
  await value1.pressSequentially('{{ $node["');
  const suggestList = settingsPanel.getByRole("listbox", { name: "Expression suggestions" });
  await expect(suggestList).toBeVisible();
  await expect(suggestList).toContainText("Manual trigger");

  await value1.press("Enter");
  await expect(value1).toHaveValue('{{ $node["Manual trigger"] }}');
  await expect(suggestList).toBeVisible();
  await expect(suggestList.getByRole("option")).toHaveCount(1);
  await expect(suggestList).toContainText(".json");

  expect(errors).toEqual([]);
});
