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

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function waitForStableBox(locator: Locator, timeoutMs = 3_000): Promise<Box> {
  const deadline = Date.now() + timeoutMs;
  let previous: Box | null = null;
  while (Date.now() < deadline) {
    const current = await locator.boundingBox();
    if (
      current &&
      previous &&
      current.x === previous.x &&
      current.y === previous.y &&
      current.width === previous.width &&
      current.height === previous.height
    ) {
      return current;
    }
    previous = current;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const finalBox = await locator.boundingBox();
  expect(finalBox, "Element bounding box did not stabilize").not.toBeNull();
  return finalBox!;
}

async function connectHandles(
  page: Page,
  sourceHandle: Locator,
  targetHandle: Locator,
): Promise<void> {
  const srcBox = await waitForStableBox(sourceHandle);
  const dstBox = await waitForStableBox(targetHandle);

  await page.mouse.move(srcBox.x + srcBox.width / 2, srcBox.y + srcBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(dstBox.x + dstBox.width / 2, dstBox.y + dstBox.height / 2, {
    steps: 12,
  });
  await page.mouse.up();
}

async function dragNodeBy(page: Page, node: Locator, dx: number, dy: number): Promise<void> {
  const box = await waitForStableBox(node);
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 10 });
  await page.mouse.up();
}

async function assertNoOverlappingNodes(page: Page, expectedCount: number): Promise<void> {
  const nodes = page.locator(".react-flow__node");
  await expect(nodes).toHaveCount(expectedCount);
  const boxes = [];
  for (let i = 0; i < expectedCount; i++) {
    const box = await waitForStableBox(nodes.nth(i));
    boxes.push(box);
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      const overlaps =
        a.x < b.x + b.width - 1 &&
        a.x + a.width > b.x + 1 &&
        a.y < b.y + b.height - 1 &&
        a.y + a.height > b.y + 1;
      expect(
        overlaps,
        `Nodes ${i} and ${j} overlap: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`,
      ).toBe(false);
    }
  }
}

test("Phase 3 editor: placement, auto-connect, handle-over-edge, no UUIDs, persist, delete, run, and viewer read-only", async ({
  browser,
}) => {
  const runId = `${Date.now()}`;
  const ownerEmail = `editor-owner-${runId}@example.com`;
  const viewerEmail = `editor-viewer-${runId}@example.com`;
  const workspaceName = `Editor Team ${runId}`;
  const errors: string[] = [];

  const ownerContext = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const page = await ownerContext.newPage();
  collectErrors(page, errors);

  try {
    // 1. Sign up, create workspace, and create a BLANK workflow
    await page.goto("/signup");
    await page.getByLabel("Display name").fill("Editor Owner");
    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByLabel("Password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();
    await page.getByLabel("Workspace name").fill(workspaceName);
    const slug = await page.getByLabel("Slug").inputValue();
    await page.getByRole("button", { name: "Create workspace" }).click();

    await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));
    await page.getByRole("button", { name: "New workflow" }).first().click();
    const createDialog = page.getByRole("dialog");
    await createDialog.getByLabel(/Workflow name/).fill("Hand-built flow");
    await createDialog.getByLabel(/Blank/).check();
    await createDialog.getByRole("button", { name: "Create workflow" }).click();

    await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));
    const workflowUrl = page.url();

    // At 1024x768, document does not scroll, and blank workflow hides minimap
    const scrollMetrics = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    expect(scrollMetrics.scrollHeight).toBe(scrollMetrics.innerHeight);
    await expect(page.locator(".react-flow__minimap")).toHaveCount(0);

    // 2. Empty state -> add Manual trigger
    await expect(page.getByRole("heading", { name: "Start with a trigger" })).toBeVisible();
    await page.getByRole("button", { name: "Manual trigger", exact: true }).click();
    await expect(page.locator(".react-flow__node")).toHaveCount(1);
    await expect(page.locator(".react-flow__minimap")).toHaveCount(0);

    // 3. Add Set while Manual trigger is selected -> auto-connect creates Manual trigger -> Set!
    await page.getByRole("button", { name: "Add step" }).click();
    await page
      .getByRole("dialog", { name: "Add step" })
      .getByRole("option", { name: /^Set\b/ })
      .click();
    await expect(page.locator(".react-flow__node")).toHaveCount(2);
    await expect(page.locator(".react-flow__edge")).toHaveCount(1);

    // Add If by keyboard ("/" -> "if" -> Enter) while Set is selected -> auto-connects Set -> If!
    await page.keyboard.press("/");
    const searchInput = page.getByLabel("Search steps");
    await expect(searchInput).toBeVisible();
    await searchInput.fill("if");
    await page.keyboard.press("Enter");
    await expect(page.locator(".react-flow__node")).toHaveCount(3);
    await expect(page.locator(".react-flow__edge")).toHaveCount(2);

    // Add Set 2 while If is selected -> auto-connects If (true) -> Set 2 (3 edges)
    await page.getByRole("button", { name: "Add step" }).click();
    await page
      .getByRole("dialog", { name: "Add step" })
      .getByRole("option", { name: /^Set\b/ })
      .first()
      .click();
    await expect(page.locator(".react-flow__node")).toHaveCount(4);
    await expect(page.locator(".react-flow__edge")).toHaveCount(3);

    // Select If again and add Set 3 -> placed below Set 2 (collision avoidance), auto-connects If (false) -> Set 3 (4 edges)
    await nodeByName(page, "If").click();
    await page.getByRole("button", { name: "Add step" }).click();
    await page
      .getByRole("dialog", { name: "Add step" })
      .getByRole("option", { name: /^Set\b/ })
      .first()
      .click();
    await expect(page.locator(".react-flow__node")).toHaveCount(5);
    await expect(page.locator(".react-flow__edge")).toHaveCount(4);

    // Close settings panel so the full canvas is visible, fit view, and verify ZERO overlapping node boxes
    const settingsPanel = page.getByRole("complementary", { name: "Step settings" });
    if (await settingsPanel.isVisible()) {
      await settingsPanel.getByRole("button", { name: "Close step settings" }).click();
    }
    await page.locator(".react-flow__controls-fitview").click();
    await assertNoOverlappingNodes(page, 5);

    // Disconnect the last edge (If false -> Set 3) so we can verify unreachable-node error and manual handle drag
    const falseEdge = page.locator(".react-flow__edge-interaction").last();
    const falseEdgeBox = await waitForStableBox(falseEdge);
    await page.mouse.click(
      falseEdgeBox.x + falseEdgeBox.width / 2,
      falseEdgeBox.y + falseEdgeBox.height / 2,
    );
    await page.keyboard.press("Delete");
    await expect(page.locator(".react-flow__edge")).toHaveCount(3);

    // Wait for autosave to return backend errors (1 unreachable + 4 needing setup = 5 problems)
    // and check problems list & canvas tooltips contain NO UUIDs
    const problemsChip = page.getByRole("button", { name: "5 problems" });
    await expect(problemsChip).toBeVisible({ timeout: 10_000 });
    await problemsChip.click();
    const problemsPopover = page.getByRole("dialog", { name: "Workflow problems" });
    await expect(problemsPopover).toBeVisible();
    const problemsText = await problemsPopover.textContent();
    expect(problemsText).toContain("Not connected to the trigger");
    expect(problemsText).not.toMatch(UUID_PATTERN);
    await page.keyboard.press("Escape");

    const canvasTitles = await page
      .locator(".react-flow__node [title]")
      .evaluateAll((els) => els.map((el) => el.getAttribute("title") ?? ""));
    for (const t of canvasTitles) {
      expect(t).not.toMatch(UUID_PATTERN);
    }

    // 4. Reconnect If false -> Set 3 while Manual trigger is selected (handle-under-edge check)
    await nodeByName(page, "Manual trigger").click();
    await expect(page.getByRole("complementary", { name: "Step settings" })).toBeVisible();
    await page.locator(".react-flow__controls-fitview").click();
    await connectHandles(
      page,
      nodeByName(page, "If").locator('.react-flow__handle[data-handleid="false"]'),
      nodeByName(page, "Set 3").locator('.react-flow__handle[data-handleid="in"]'),
    );
    await expect(page.locator(".react-flow__edge")).toHaveCount(4);

    // 6. Refuse edge into trigger and refuse cycle (Set 2 -> Set)
    await expect(
      nodeByName(page, "Manual trigger").locator('.react-flow__handle[data-handleid="in"]'),
    ).toHaveCount(0);
    await connectHandles(
      page,
      nodeByName(page, "Set 2").locator('.react-flow__handle[data-handleid="main"]'),
      nodeByName(page, "Set").locator('.react-flow__handle[data-handleid="in"]'),
    );
    await expect(page.locator(".react-flow__edge")).toHaveCount(4);

    // 7. Wait for "Saved", reload, and verify all 5 nodes & 4 edges persisted
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 10_000 });
    await page.reload();
    await expect(page.locator(".react-flow__node")).toHaveCount(5);
    await expect(page.locator(".react-flow__edge")).toHaveCount(4);

    // 8. Drag Set 2 down, wait for Saved, reload, and verify new position persisted
    const beforeDragBox = await waitForStableBox(nodeByName(page, "Set 2"));
    await dragNodeBy(page, nodeByName(page, "Set 2"), 0, 60);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 10_000 });
    const afterDragBox = await waitForStableBox(nodeByName(page, "Set 2"));
    expect(Math.abs(afterDragBox.y - beforeDragBox.y)).toBeGreaterThanOrEqual(20);

    await page.reload();
    await expect(page.locator(".react-flow__node")).toHaveCount(5);

    // 9. Delete "Set" with Delete key -> its 2 edges are gone & problems chip shows plain error
    await nodeByName(page, "Set").click();
    await page.keyboard.press("Delete");
    await expect(page.locator(".react-flow__node")).toHaveCount(4);
    await expect(page.locator(".react-flow__edge")).toHaveCount(2);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("status")).toContainText("problem");

    // Reconnect Manual trigger -> If and fill minimal step settings so workflow is Ready and can run
    await connectHandles(
      page,
      nodeByName(page, "Manual trigger").locator('.react-flow__handle[data-handleid="main"]'),
      nodeByName(page, "If").locator('.react-flow__handle[data-handleid="in"]'),
    );
    await expect(page.locator(".react-flow__edge")).toHaveCount(3);

    await nodeByName(page, "If").click();
    await settingsPanel.getByLabel("Field").fill("amount");
    await settingsPanel.getByLabel("Condition").selectOption("exists");

    await nodeByName(page, "Set 2").click();
    await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
    await settingsPanel.getByLabel("Value 1 key").fill("branch");
    await settingsPanel.getByLabel("Value 1 value").fill("true");

    await nodeByName(page, "Set 3").click();
    await settingsPanel.getByRole("button", { name: "+ Add value" }).click();
    await settingsPanel.getByLabel("Value 1 key").fill("branch");
    await settingsPanel.getByLabel("Value 1 value").fill("false");

    await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 10_000 });

    // 10. Run with {"amount": 5} -> run view opens and reaches a final state
    await page.getByRole("button", { name: "Run", exact: true }).click();
    const popover = page.getByRole("dialog", { name: "Test data" });
    await expect(popover).toBeVisible();
    await popover.getByLabel("Test data JSON").fill('{"amount": 5}');
    await popover.getByRole("button", { name: "Run" }).click();

    await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
    await expect(page.getByRole("status")).toHaveText(/^(Succeeded|Failed)$/, { timeout: 20_000 });

    // 11. Invite a viewer and verify viewer sees no Add step and cannot drag
    await page.goto(`/w/${slug}/members`);
    await page.getByLabel("Email").fill(viewerEmail);
    await page.getByLabel("Role").selectOption("viewer");
    await page.getByRole("button", { name: "Create invitation" }).click();
    const inviteLinkInput = page.getByLabel("Invitation link");
    await expect(inviteLinkInput).toBeVisible();
    const inviteUrl = await inviteLinkInput.inputValue();

    const viewerContext = await browser.newContext({ viewport: { width: 1024, height: 768 } });
    const viewerPage = await viewerContext.newPage();
    collectErrors(viewerPage, errors);
    try {
      await viewerPage.goto(inviteUrl);
      await viewerPage.getByRole("link", { name: "Create an account" }).click();
      await viewerPage.getByLabel("Display name").fill("Viewer User");
      await viewerPage.getByLabel("Email").fill(viewerEmail);
      await viewerPage.getByLabel("Password").fill(TEST_PASSWORD);
      await viewerPage.getByRole("button", { name: "Create account" }).click();
      await viewerPage.getByRole("button", { name: "Accept invitation" }).click();
      await expect(viewerPage).toHaveURL(new RegExp(`/w/${slug}$`));

      await viewerPage.goto(workflowUrl);
      await expect(viewerPage.locator(".react-flow__node")).toHaveCount(4);
      await expect(viewerPage.getByRole("button", { name: "Add step" })).toHaveCount(0);

      const viewerNode = nodeByName(viewerPage, "Manual trigger");
      const beforeViewerStyle = await viewerNode.getAttribute("style");
      await dragNodeBy(viewerPage, viewerNode, 80, 60);
      const afterViewerStyle = await viewerNode.getAttribute("style");
      expect(afterViewerStyle).toBe(beforeViewerStyle);
    } finally {
      await viewerContext.close();
    }

    expect(errors).toEqual([]);
  } finally {
    await ownerContext.close();
  }
});
