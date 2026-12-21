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

async function dragNodeBy(page: Page, node: Locator, dx: number, dy: number): Promise<void> {
  const box = await waitForStableBox(node);
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 10 });
  await page.mouse.up();
}

test("Phase 5 undo and redo: canvas edits, settings panel, shortcuts, text input isolation, and autosave", async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.setViewportSize({ width: 1280, height: 800 });

  const runId = `${Date.now()}`;
  const email = `undo-${runId}@example.com`;
  const workspaceName = `Undo Lab ${runId}`;

  // 1. Sign up, create workspace, create blank workflow
  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Undo Tester");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();
  await page.getByLabel("Workspace name").fill(workspaceName);
  const workspaceSlug = await page.getByLabel("Slug").inputValue();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspaceSlug}$`));

  await page.getByRole("button", { name: "New workflow" }).first().click();
  const createDialog = page.getByRole("dialog");
  await createDialog.getByLabel(/Workflow name/).fill("Undo Flow");
  await createDialog.getByLabel(/Blank/).check();
  await createDialog.getByRole("button", { name: "Create workflow" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspaceSlug}/workflows/[0-9a-f-]{36}$`));

  const undoButton = page.getByRole("button", { name: "Undo" });
  const redoButton = page.getByRole("button", { name: "Redo" });
  await expect(undoButton).toBeDisabled();
  await expect(redoButton).toBeDisabled();

  // 2. Add Manual trigger and Set (auto-connected)
  await page.getByRole("button", { name: "Manual trigger", exact: true }).click();
  await expect(nodeByName(page, "Manual trigger")).toBeVisible();
  await expect(undoButton).toBeEnabled();
  await expect(undoButton).toHaveAttribute("title", "Undo Add step");

  await page.getByRole("button", { name: "Add step" }).click();
  await page
    .getByRole("dialog", { name: "Add step" })
    .getByRole("option", { name: /^Set\b/ })
    .click();
  await expect(nodeByName(page, "Set")).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);

  // 3. Rename Set -> Prepare
  const settings = page.getByRole("complementary", { name: "Step settings" });
  await expect(settings).toBeVisible();
  const nameInput = settings.getByLabel("Name");
  await nameInput.fill("Prepare");
  await nameInput.press("Enter");
  await expect(nodeByName(page, "Prepare")).toBeVisible();
  await expect(undoButton).toHaveAttribute("title", "Undo Rename step");

  // 4. Change a Set value (key="tier", value="vip")
  await settings.getByRole("button", { name: "+ Add value" }).click();
  const keyInput = settings.getByLabel("Value 1 key");
  const valueInput = settings.getByLabel("Value 1 value");
  await keyInput.fill("tier");
  await valueInput.fill("vip");
  await expect(undoButton).toHaveAttribute("title", "Undo Change settings");

  // 5. Drag Set node (waitForStableBox before drag)
  const prepareNode = nodeByName(page, "Prepare");
  const beforeDragBox = await waitForStableBox(prepareNode);
  await dragNodeBy(page, prepareNode, 0, 120);
  const afterDragBox = await waitForStableBox(prepareNode);
  expect(afterDragBox.y - beforeDragBox.y).toBeGreaterThan(40);
  await expect(undoButton).toHaveAttribute("title", "Undo Move step");

  // 6. Delete the connection
  const edgeInteraction = page.locator(".react-flow__edge-interaction").first();
  const edgeBox = await waitForStableBox(edgeInteraction);
  await page.mouse.click(edgeBox.x + edgeBox.width / 2, edgeBox.y + edgeBox.height / 2);
  await page.keyboard.press("Delete");
  await expect(page.locator(".react-flow__edge")).toHaveCount(0);
  await expect(undoButton).toHaveAttribute("title", "Undo Delete connection");

  // 7. Undo Delete connection using Undo button -> edge restored
  await undoButton.click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await expect(undoButton).toHaveAttribute("title", "Undo Move step");
  await expect(redoButton).toHaveAttribute("title", "Redo Delete connection");

  // 8. Undo Move step using Ctrl+Z -> Prepare returns to original y
  await page.keyboard.press("Control+z");
  const afterUndoMoveBox = await waitForStableBox(nodeByName(page, "Prepare"));
  expect(Math.abs(afterUndoMoveBox.y - beforeDragBox.y)).toBeLessThan(6);
  await expect(undoButton).toHaveAttribute("title", "Undo Change settings");

  // 9. Select Prepare so we can verify settings panel updates on Undo/Redo
  await nodeByName(page, "Prepare").click();
  await expect(settings).toBeVisible();
  await expect(settings.getByLabel("Value 1 key")).toHaveValue("tier");
  await expect(settings.getByLabel("Value 1 value")).toHaveValue("vip");

  // Undo Change settings via button -> value row disappears in settings panel
  await undoButton.click();
  await expect(settings.getByLabel("Value 1 key")).toHaveCount(0);
  await expect(undoButton).toHaveAttribute("title", "Undo Rename step");

  // 10. Undo Rename step via Ctrl+Z -> step renamed back to "Set" on canvas & panel
  await page.keyboard.press("Control+z");
  await expect(nodeByName(page, "Set")).toBeVisible();
  await expect(settings.getByLabel("Name")).toHaveValue("Set");
  await expect(redoButton).toHaveAttribute("title", "Redo Rename step");

  // 11. Redo Rename step with Ctrl+Shift+Z, then Redo Change settings with Ctrl+Y
  await page.keyboard.press("Control+Shift+Z");
  await expect(nodeByName(page, "Prepare")).toBeVisible();
  await expect(settings.getByLabel("Name")).toHaveValue("Prepare");

  await page.keyboard.press("Control+y");
  await expect(settings.getByLabel("Value 1 key")).toHaveValue("tier");
  await expect(settings.getByLabel("Value 1 value")).toHaveValue("vip");
  await expect(undoButton).toHaveAttribute("title", "Undo Change settings");

  // 12. Ctrl+Z inside a text field only undoes the text, not the canvas
  const panelNameInput = settings.getByLabel("Name");
  await panelNameInput.click();
  await page.keyboard.type(" Extra");
  await expect(panelNameInput).toHaveValue("Prepare Extra");
  await page.keyboard.press("Control+z");
  await expect(panelNameInput).toHaveValue("Prepare");
  // Canvas history did not undo "Change settings"
  await expect(undoButton).toHaveAttribute("title", "Undo Change settings");
  await expect(settings.getByLabel("Value 1 value")).toHaveValue("vip");

  // 13. Undo once more, rename with surrounding spaces, verify trimming + reload + Ctrl+Z
  await undoButton.click();
  await expect(settings.getByLabel("Value 1 key")).toHaveCount(0);

  const spacedNameInput = settings.getByLabel("Name");
  await spacedNameInput.fill("  Spaced name  ");
  await spacedNameInput.press("Enter");
  await expect(nodeByName(page, "Spaced name")).toBeVisible();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });

  await page.reload();
  await expect(nodeByName(page, "Spaced name")).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  // Reload starts with empty session history
  await expect(undoButton).toBeDisabled();
  await expect(redoButton).toBeDisabled();

  await nodeByName(page, "Spaced name").click();
  await expect(settings).toBeVisible();
  await expect(settings.getByLabel("Name")).toHaveValue("Spaced name");
  await expect(settings.getByLabel("Value 1 key")).toHaveCount(0);

  // Rename with surrounding spaces again and verify Ctrl+Z on canvas restores "Spaced name"
  await settings.getByLabel("Name").fill("  Trimmed name  ");
  await settings.getByLabel("Name").press("Enter");
  await expect(nodeByName(page, "Trimmed name")).toBeVisible();
  await nodeByName(page, "Manual trigger").click();
  await page.keyboard.press("Control+z");
  await expect(nodeByName(page, "Spaced name")).toBeVisible();

  expect(errors).toEqual([]);
});
