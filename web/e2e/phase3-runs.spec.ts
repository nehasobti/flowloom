import { expect, test, type Page } from "@playwright/test";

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

function nodeCardByName(page: Page, name: string) {
  return page
    .locator(".react-flow__node [data-node-type]")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();
}

async function assertNoDocumentScroll(page: Page): Promise<void> {
  await expect(async () => {
    const metrics = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    expect(metrics.scrollHeight).toBe(metrics.innerHeight);
  }).toPass({ timeout: 5000 });
}

async function assertTopBarSingleLineAndNameVisible(
  page: Page,
  expectedName: string,
): Promise<void> {
  const heading = page.getByRole("heading", { name: expectedName, exact: true });
  await expect(heading).toBeVisible();

  const check = await heading.evaluate((h1) => {
    const topBar = h1.parentElement?.parentElement;
    if (!topBar) {
      return { ok: false, reason: "no topBar" };
    }
    const barRect = topBar.getBoundingClientRect();
    const h1Rect = h1.getBoundingClientRect();
    const isTruncated = h1.scrollWidth > h1.clientWidth + 1;
    const interactiveEls = Array.from(topBar.querySelectorAll("a, button, h1, [role='status']"));
    const wrapped = interactiveEls
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 40;
      })
      .map((el) => el.textContent?.trim() ?? el.tagName);
    return {
      ok: !isTruncated && wrapped.length === 0 && h1Rect.height <= 36 && barRect.height <= 56,
      isTruncated,
      wrapped,
      h1Height: h1Rect.height,
      barHeight: barRect.height,
    };
  });
  expect(check.ok, JSON.stringify(check)).toBe(true);
}

test("Phase 3 runs: run both branches, inspect results, reload ?run=, reject invalid JSON, and fit at 1024x768 & 1440x900", async ({
  page,
}) => {
  const runId = `${Date.now()}`;
  const email = `runs-e2e-${runId}@example.com`;
  const workspaceName = `Runs Team ${runId}`;
  const errors: string[] = [];
  collectErrors(page, errors);

  await page.setViewportSize({ width: 1024, height: 768 });

  // 1. Sign up, create workspace, and create the lead routing example workflow
  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Runs Owner");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();
  await page.getByLabel("Workspace name").fill(workspaceName);
  const slug = await page.getByLabel("Slug").inputValue();
  await page.getByRole("button", { name: "Create workspace" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));
  await page.getByRole("button", { name: "New workflow" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(/Workflow name/).fill("Lead routing");
  await dialog.getByLabel(/Example: lead routing/).check();
  await dialog.getByRole("button", { name: "Create workflow" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));
  await expect(page.locator(".react-flow__node")).toHaveCount(5);

  // Editor view at 1024x768: no document scroll, top bar single-line with full name
  await assertNoDocumentScroll(page);
  await assertTopBarSingleLineAndNameVisible(page, "Lead routing");

  // Editor view at 1440x900: no document scroll
  await page.setViewportSize({ width: 1440, height: 900 });
  await assertNoDocumentScroll(page);
  await page.setViewportSize({ width: 1024, height: 768 });

  // 2. Invalid JSON in test data -> inline error, no run started
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const popover = page.getByRole("dialog", { name: "Test data" });
  await expect(popover).toBeVisible();
  const textarea = popover.getByLabel("Test data JSON");
  await textarea.fill("{not valid json");
  await popover.getByRole("button", { name: "Run" }).click();
  await expect(popover.getByRole("alert")).toContainText("Invalid JSON");
  await expect(page).not.toHaveURL(/\?run=/);

  // 3. Run with {"name":"Dana","amount":250} -> wait for Succeeded
  await textarea.fill('{"name": "Dana", "amount": 250}');
  await popover.getByRole("button", { name: "Run" }).click();

  await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
  await expect(page.getByRole("status")).toHaveText("Succeeded", { timeout: 20_000 });

  // Run view at 1024x768: no document scroll, single-line top bar with full name,
  // minimap hidden, node name text >= 11px tall, Start/Add source/Big deal? fully inside pane,
  // and Start's left edge 64px (±2) from pane's left edge
  await assertNoDocumentScroll(page);
  await assertTopBarSingleLineAndNameVisible(page, "Lead routing");
  await expect(page.locator(".react-flow__minimap")).toHaveCount(0);

  await expect(async () => {
    const paneBox = await page.locator(".react-flow").boundingBox();
    expect(paneBox).not.toBeNull();
    if (!paneBox) {
      return;
    }

    const startNameBox = await page
      .locator(".react-flow__node")
      .getByText("Start", { exact: true })
      .first()
      .boundingBox();
    expect(startNameBox).not.toBeNull();
    expect(startNameBox!.height).toBeGreaterThanOrEqual(11);

    const startNodeBox = await nodeCardByName(page, "Start").boundingBox();
    const addSourceBox = await nodeCardByName(page, "Add source").boundingBox();
    const bigDealBox = await nodeCardByName(page, "Big deal?").boundingBox();
    expect(startNodeBox).not.toBeNull();
    expect(addSourceBox).not.toBeNull();
    expect(bigDealBox).not.toBeNull();

    const leftOffset = startNodeBox!.x - paneBox.x;
    expect(leftOffset).toBeGreaterThanOrEqual(62);
    expect(leftOffset).toBeLessThanOrEqual(66);

    for (const box of [startNodeBox!, addSourceBox!, bigDealBox!]) {
      expect(box.x).toBeGreaterThanOrEqual(paneBox.x);
      expect(box.y).toBeGreaterThanOrEqual(paneBox.y);
      expect(box.x + box.width).toBeLessThanOrEqual(paneBox.x + paneBox.width);
      expect(box.y + box.height).toBeLessThanOrEqual(paneBox.y + paneBox.height);
    }
  }).toPass({ timeout: 5000 });

  // Run view at 1440x900: no document scroll and all 5 nodes fully inside the pane
  await page.setViewportSize({ width: 1440, height: 900 });
  await assertNoDocumentScroll(page);
  await expect(async () => {
    const paneBox = await page.locator(".react-flow").boundingBox();
    expect(paneBox).not.toBeNull();
    if (!paneBox) {
      return;
    }
    const allNodes = page.locator(".react-flow__node");
    const count = await allNodes.count();
    expect(count).toBe(5);
    for (let i = 0; i < count; i++) {
      const box = await allNodes.nth(i).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(paneBox.x);
      expect(box!.y).toBeGreaterThanOrEqual(paneBox.y);
      expect(box!.x + box!.width).toBeLessThanOrEqual(paneBox.x + paneBox.width);
      expect(box!.y + box!.height).toBeLessThanOrEqual(paneBox.y + paneBox.height);
    }
  }).toPass({ timeout: 5000 });
  await page.setViewportSize({ width: 1024, height: 768 });

  // Start, Add source, Big deal?, Mark VIP succeeded; Mark standard dimmed (not_run)
  await expect(nodeCardByName(page, "Start")).toHaveAttribute("data-run-status", "succeeded");
  await expect(nodeCardByName(page, "Add source")).toHaveAttribute("data-run-status", "succeeded");
  await expect(nodeCardByName(page, "Big deal?")).toHaveAttribute("data-run-status", "succeeded");
  await expect(nodeCardByName(page, "Mark VIP")).toHaveAttribute("data-run-status", "succeeded");
  await expect(nodeCardByName(page, "Mark standard")).toHaveAttribute("data-run-status", "not_run");

  // Select Big deal? -> panel says "Took the true branch"
  const resultsPanel = page.getByRole("complementary", { name: "Run results" });
  await resultsPanel.getByRole("option", { name: /Big deal\?/ }).click();
  await expect(resultsPanel.getByText("Took the true branch")).toBeVisible();

  // Select Mark VIP -> output contains "tier": "vip"
  await resultsPanel.getByRole("option", { name: /Mark VIP/ }).click();
  const stepDetails = resultsPanel.getByRole("region", { name: "Selected step details" });
  await expect(stepDetails).toContainText('"tier"');
  await expect(stepDetails).toContainText('"vip"');

  // 4. Run again directly from run view with amount 50 -> Mark standard succeeded, Mark VIP dimmed
  const firstRunUrl = page.url();
  await page.getByRole("button", { name: "Run again", exact: true }).click();
  const popover2 = page.getByRole("dialog", { name: "Test data" });
  await expect(popover2).toBeVisible();
  await popover2.getByLabel("Test data JSON").fill('{"name": "Dana", "amount": 50}');
  await popover2.getByRole("button", { name: "Run" }).click();

  await expect(popover2).toBeHidden();
  await expect(page).not.toHaveURL(firstRunUrl);
  await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
  await expect(page.getByRole("status")).toHaveText("Succeeded", { timeout: 20_000 });
  await expect(nodeCardByName(page, "Mark standard")).toHaveAttribute(
    "data-run-status",
    "succeeded",
  );
  await expect(nodeCardByName(page, "Mark VIP")).toHaveAttribute("data-run-status", "not_run");

  // 5. Runs dropdown shows 2 runs
  await page.getByRole("button", { name: /Runs/ }).click();
  const runsMenu = page.getByRole("menu", { name: "Recent runs" });
  await expect(runsMenu.getByRole("menuitem")).toHaveCount(2);
  await page.keyboard.press("Escape");

  // 6. Reload with ?run= shows the same result
  await page.reload();
  await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
  await expect(page.getByRole("status")).toHaveText("Succeeded");
  await expect(nodeCardByName(page, "Mark standard")).toHaveAttribute(
    "data-run-status",
    "succeeded",
  );
  await expect(nodeCardByName(page, "Mark VIP")).toHaveAttribute("data-run-status", "not_run");

  // 7. Close run returns to editor view
  await page.getByRole("button", { name: "Close run" }).click();
  await expect(page).not.toHaveURL(/\?run=/);
  await assertNoDocumentScroll(page);

  expect(errors).toEqual([]);
});
