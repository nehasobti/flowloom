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

test("Phase 3 workflows: create example workflow, inspect canvas, return to list, create blank workflow", async ({
  page,
}) => {
  const runId = `${Date.now()}`;
  const email = `wf-e2e-${runId}@example.com`;
  const workspaceName = `Canvas Team ${runId}`;
  const errors: string[] = [];
  collectErrors(page, errors);

  // 1. Sign up and create workspace
  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Canvas Owner");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();
  await page.getByLabel("Workspace name").fill(workspaceName);
  const slug = await page.getByLabel("Slug").inputValue();
  await page.getByRole("button", { name: "Create workspace" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));
  await expect(page.getByRole("heading", { name: "Workflows", exact: true })).toBeVisible();

  // 2. Create "Example: lead routing" workflow
  await page.getByRole("button", { name: "New workflow" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(/Workflow name/).fill("Lead routing");
  await dialog.getByLabel(/Example: lead routing/).check();
  await dialog.getByRole("button", { name: "Create workflow" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));
  await expect(page.getByRole("heading", { name: "Lead routing" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Ready");

  // Canvas shows 5 nodes, 4 edges, and "true"/"false" branch labels
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  await expect(page.locator(".react-flow__edge")).toHaveCount(4);
  await expect(page.getByText("true", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("false", { exact: true }).first()).toBeVisible();

  // 3. Go back to Workflows list -> Lead routing appears
  await page.getByRole("link", { name: /← Workflows/ }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));
  await expect(page.getByRole("link", { name: /Lead routing/ })).toBeVisible();

  // 4. Create a "Blank" workflow -> empty state hint + "1 problem" (EMPTY_GRAPH)
  await page.getByRole("button", { name: "New workflow" }).click();
  const blankDialog = page.getByRole("dialog");
  await expect(blankDialog).toBeVisible();
  await blankDialog.getByLabel(/Workflow name/).fill("Blank flow");
  await blankDialog.getByLabel(/Blank/).check();
  await blankDialog.getByRole("button", { name: "Create workflow" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));
  await expect(page.getByText("This workflow has no steps yet.")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("1 problem");
  await expect(page.locator(".react-flow__node")).toHaveCount(0);

  // Zero console/page errors (including CSP) across all pages
  expect(errors).toEqual([]);
});

const MIN_CANVAS_MARGIN_PX = 24;

async function assertAllNodesInsidePane(page: Page, expectedCount: number): Promise<void> {
  const pane = page.locator(".react-flow");
  const nodes = page.locator(".react-flow__node");
  const handles = page.locator(".react-flow__handle");
  await expect(nodes).toHaveCount(expectedCount);

  await expect(async () => {
    const paneBox = await pane.boundingBox();
    expect(paneBox).not.toBeNull();
    if (!paneBox) {
      return;
    }

    const handleCount = await handles.count();
    expect(handleCount).toBeGreaterThan(0);

    for (let i = 0; i < expectedCount; i++) {
      const nodeBox = await nodes.nth(i).boundingBox();
      expect(nodeBox).not.toBeNull();
      if (!nodeBox) {
        return;
      }
      expect(nodeBox.x).toBeGreaterThanOrEqual(paneBox.x + MIN_CANVAS_MARGIN_PX);
      expect(nodeBox.y).toBeGreaterThanOrEqual(paneBox.y + MIN_CANVAS_MARGIN_PX);
      expect(nodeBox.x + nodeBox.width).toBeLessThanOrEqual(
        paneBox.x + paneBox.width - MIN_CANVAS_MARGIN_PX,
      );
      expect(nodeBox.y + nodeBox.height).toBeLessThanOrEqual(
        paneBox.y + paneBox.height - MIN_CANVAS_MARGIN_PX,
      );
    }

    for (let i = 0; i < handleCount; i++) {
      const handleBox = await handles.nth(i).boundingBox();
      expect(handleBox).not.toBeNull();
      if (!handleBox) {
        return;
      }
      expect(handleBox.x).toBeGreaterThanOrEqual(paneBox.x + MIN_CANVAS_MARGIN_PX);
      expect(handleBox.y).toBeGreaterThanOrEqual(paneBox.y + MIN_CANVAS_MARGIN_PX);
      expect(handleBox.x + handleBox.width).toBeLessThanOrEqual(
        paneBox.x + paneBox.width - MIN_CANVAS_MARGIN_PX,
      );
      expect(handleBox.y + handleBox.height).toBeLessThanOrEqual(
        paneBox.y + paneBox.height - MIN_CANVAS_MARGIN_PX,
      );
    }
  }).toPass({ timeout: 5000 });
}

test("Phase 3 canvas auto-fits at 1024x768, 1440x900, and on resize, and stops after user zoom", async ({
  page,
}) => {
  const runId = `${Date.now()}`;
  const email = `fit-e2e-${runId}@example.com`;
  const workspaceName = `Fit Team ${runId}`;
  const errors: string[] = [];
  collectErrors(page, errors);

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Fit Owner");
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
  await dialog.getByLabel(/Workflow name/).fill("Fit test");
  await dialog.getByLabel(/Example: lead routing/).check();
  await dialog.getByRole("button", { name: "Create workflow" }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));

  // 1. At 1024x768, every node fits fully inside the canvas pane on load
  await assertAllNodesInsidePane(page, 5);

  // 2. Reload at 1440x900 -> every node fits fully inside the canvas pane
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await assertAllNodesInsidePane(page, 5);

  // 3. Resize from 1440x900 to 1024x768 before any user interaction -> still fits
  await page.setViewportSize({ width: 1024, height: 768 });
  await assertAllNodesInsidePane(page, 5);

  // 4. After user zooms in, a window resize does NOT re-fit
  const viewport = page.locator(".react-flow__viewport");
  const zoomInButton = page.locator(".react-flow__controls-zoomin");
  await zoomInButton.click();
  await zoomInButton.click();
  await zoomInButton.click();
  const transformAfterZoom = await viewport.getAttribute("style");
  expect(transformAfterZoom).toBeTruthy();

  await page.setViewportSize({ width: 1440, height: 900 });
  // Give ResizeObserver + rAF frames a moment to fire if they were going to re-fit
  await page.waitForTimeout(300);
  const transformAfterResize = await viewport.getAttribute("style");
  expect(transformAfterResize).toBe(transformAfterZoom);

  expect(errors).toEqual([]);
});
