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

test("Phase 5 node panel: server list, favourites, recent, Tab insert after Set and If branches, no free output note, and undo", async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.setViewportSize({ width: 1280, height: 800 });

  const runId = `${Date.now()}`;
  const email = `nodepanel-${runId}@example.com`;
  const workspaceName = `NodePanel Lab ${runId}`;

  // 1. Sign up, create workspace, create blank workflow
  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Panel Tester");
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
  await createDialog.getByLabel(/Workflow name/).fill("Node Panel Flow");
  await createDialog.getByLabel(/Blank/).check();
  await createDialog.getByRole("button", { name: "Create workflow" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspaceSlug}/workflows/[0-9a-f-]{36}$`));

  // 2. Add Manual trigger and Set
  await page.getByRole("button", { name: "Manual trigger", exact: true }).click();
  await expect(nodeByName(page, "Manual trigger")).toBeVisible();

  await page.getByRole("button", { name: "Add step" }).click();
  const addDialog = page.getByRole("dialog", { name: "Add step" });
  await addDialog
    .getByRole("group", { name: "Actions" })
    .getByRole("option", { name: /^Set\b/ })
    .click();
  await expect(nodeByName(page, "Set")).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);

  // 3. Open panel, star "If", check Favourites shows If and Recently used shows Set first
  await page.getByRole("button", { name: "Add step" }).click();
  await expect(addDialog).toBeVisible();
  await addDialog.getByRole("button", { name: "Add If to favourites" }).click();

  const favGroup = addDialog.getByRole("group", { name: "Favourites" });
  await expect(favGroup.getByRole("option", { name: /^If\b/ })).toBeVisible();

  const recentGroup = addDialog.getByRole("group", { name: "Recently used" });
  const recentOptions = recentGroup.getByRole("option");
  await expect(recentOptions.first()).toContainText("Set");

  // Wait for autosave before reloading so Manual trigger + Set persist
  await page.keyboard.press("Escape");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });

  // 4. Reload and check both Favourites and Recently used remain
  await page.reload();
  await expect(nodeByName(page, "Set")).toBeVisible();
  await page.getByRole("button", { name: "Add step" }).click();
  await expect(
    addDialog.getByRole("group", { name: "Favourites" }).getByRole("option", { name: /^If\b/ }),
  ).toBeVisible();
  await expect(
    addDialog.getByRole("group", { name: "Recently used" }).getByRole("option").first(),
  ).toContainText("Set");
  await page.keyboard.press("Escape");

  // 5. Select Set, press Tab, choose If -> check If is connected after Set
  await nodeByName(page, "Set").click();
  await page.keyboard.press("Tab");
  await expect(addDialog).toBeVisible();
  await addDialog
    .getByRole("group", { name: "Actions" })
    .getByRole("option", { name: /^If\b/ })
    .click();
  await expect(nodeByName(page, "If")).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);

  // 6. Select If, press Tab, choose Set twice -> one connects on true, one on false
  await nodeByName(page, "If").click();
  await page.keyboard.press("Tab");
  await expect(addDialog).toBeVisible();
  await addDialog
    .getByRole("group", { name: "Actions" })
    .getByRole("option", { name: /^Set\b/ })
    .click();
  await expect(nodeByName(page, "Set 2")).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(3);
  await expect(page.locator(".react-flow__edge-text", { hasText: "true" })).toHaveCount(1);

  await nodeByName(page, "If").click();
  await page.keyboard.press("Tab");
  await expect(addDialog).toBeVisible();
  await addDialog
    .getByRole("group", { name: "Actions" })
    .getByRole("option", { name: /^Set\b/ })
    .click();
  await expect(nodeByName(page, "Set 3")).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(4);
  await expect(page.locator(".react-flow__edge-text", { hasText: "false" })).toHaveCount(1);

  // 7. Select If again, Tab, choose Set -> "No free output on If" note and no new edge
  await nodeByName(page, "If").click();
  await page.keyboard.press("Tab");
  await expect(addDialog).toBeVisible();
  await addDialog
    .getByRole("group", { name: "Actions" })
    .getByRole("option", { name: /^Set\b/ })
    .click();
  await expect(nodeByName(page, "Set 4")).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(4);
  await expect(page.getByRole("status").filter({ hasText: "No free output on If" })).toBeVisible();

  // 8. Ctrl+Z removes the last step (Set 4)
  await nodeByName(page, "If").click();
  await page.keyboard.press("Control+z");
  await expect(nodeByName(page, "Set 4")).toHaveCount(0);
  await expect(page.locator(".react-flow__edge")).toHaveCount(4);

  // 9. With If, Set, and HTTP request as favourites:
  //    - search box stays >= 32px high
  //    - ArrowDown scrolls the last highlighted row into view while keeping search visible
  //    - removing a focused favourite with Enter moves focus to search box
  //    - Delete while panel is open never deletes the selected canvas step even if focus is on body
  await nodeByName(page, "If").click();
  await page.getByRole("button", { name: "Add step" }).click();
  await expect(addDialog).toBeVisible();

  const actionsGroup = addDialog.getByRole("group", { name: "Actions" });
  await actionsGroup.getByRole("button", { name: "Add Set to favourites" }).click();
  await actionsGroup.getByRole("button", { name: "Add HTTP request to favourites" }).click();

  const searchBox = addDialog.getByLabel("Search steps");
  const searchBoxRect = await searchBox.boundingBox();
  expect(searchBoxRect).not.toBeNull();
  expect(searchBoxRect!.height).toBeGreaterThanOrEqual(32);

  await searchBox.focus();
  const selectableCount = await addDialog.locator('[role="option"][aria-disabled="false"]').count();
  expect(selectableCount).toBeGreaterThan(5);
  for (let i = 1; i < selectableCount; i += 1) {
    await page.keyboard.press("ArrowDown");
  }

  const lastSelectable = addDialog.locator('[role="option"][aria-disabled="false"]').last();
  await expect(lastSelectable).toHaveAttribute("aria-selected", "true");

  const listRect = await addDialog.getByRole("listbox", { name: "Step types" }).boundingBox();
  const lastRowRect = await lastSelectable.boundingBox();
  const searchAfterScrollRect = await searchBox.boundingBox();
  expect(listRect).not.toBeNull();
  expect(lastRowRect).not.toBeNull();
  expect(searchAfterScrollRect).not.toBeNull();
  expect(lastRowRect!.y).toBeGreaterThanOrEqual(listRect!.y - 1);
  expect(lastRowRect!.y + lastRowRect!.height).toBeLessThanOrEqual(
    listRect!.y + listRect!.height + 1,
  );
  expect(searchAfterScrollRect!.height).toBeGreaterThanOrEqual(32);
  await expect(searchBox).toBeVisible();

  // Remove a favourite via keyboard (Enter on focused star) -> focus moves to search box
  const countBeforePanelOps = await page.locator(".react-flow__node").count();
  const favRemoveStar = addDialog
    .getByRole("group", { name: "Favourites" })
    .getByRole("button", { name: "Remove Set from favourites" });
  await favRemoveStar.focus();
  await page.keyboard.press("Enter");
  await expect(searchBox).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".react-flow__node")).toHaveCount(countBeforePanelOps);

  // With a canvas step selected and panel open, focus body and press Delete -> step count unchanged
  await nodeByName(page, "If").click();
  await page.getByRole("button", { name: "Add step" }).click();
  await expect(addDialog).toBeVisible();
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    document.body.focus();
  });
  await page.keyboard.press("Delete");
  await expect(page.locator(".react-flow__node")).toHaveCount(countBeforePanelOps);

  expect(errors).toEqual([]);
});
