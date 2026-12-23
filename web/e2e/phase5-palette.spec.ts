import { expect, test, type Locator, type Page } from "@playwright/test";

const TEST_PASSWORD = "e2e-test-password-not-a-secret-123";
const API_URL = process.env.FLOWLOOM_API_URL ?? "http://localhost:8080";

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

test("Phase 5 command palette and shortcuts: add/undo, focus restore, same-name steps, Delete guard, theme, Ctrl+Enter, ?, save on navigate, and viewer scope", async ({
  browser,
  request,
}) => {
  const runId = `${Date.now()}`;
  const ownerEmail = `palette-owner-${runId}@example.com`;
  const viewerEmail = `palette-viewer-${runId}@example.com`;
  const workspaceName = `Palette Lab ${runId}`;
  const errors: string[] = [];

  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ownerContext.newPage();
  collectErrors(page, errors);

  try {
    // 1. Sign up, create workspace, create blank workflow
    await page.goto("/signup");
    await page.getByLabel("Display name").fill("Palette Owner");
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
    await createDialog.getByLabel(/Workflow name/).fill("Palette Flow");
    await createDialog.getByLabel(/Blank/).check();
    await createDialog.getByRole("button", { name: "Create workflow" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));
    const workflowUrl = page.url();
    const workflowId = workflowUrl.split("/workflows/")[1]!;

    // Add Manual trigger so workflow is runnable
    await page.getByRole("button", { name: "Manual trigger", exact: true }).click();
    await expect(nodeByName(page, "Manual trigger")).toBeVisible();

    // 2. Ctrl+K, type "HTTP", Enter adds the step; Ctrl+Z removes it
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await expect(palette).toBeVisible();
    const paletteSearch = palette.getByRole("combobox", { name: "Search commands" });
    await paletteSearch.fill("HTTP");
    await page.keyboard.press("Enter");
    await expect(palette).toHaveCount(0);
    await expect(nodeByName(page, "HTTP request")).toBeVisible();

    await nodeByName(page, "Manual trigger").click();
    await page.keyboard.press("Control+z");
    await expect(nodeByName(page, "HTTP request")).toHaveCount(0);

    // 3. Ctrl+K from inside a settings text box opens palette; Escape returns focus to that box.
    //    Also verify backdrop covers "+ Add step", clicking a group heading keeps focus and Escape
    //    closes ONLY the palette (not the settings panel), and Ctrl+K -> Show shortcuts -> Escape
    //    restores focus to Name.
    await nodeByName(page, "Manual trigger").click();
    const settings = page.getByRole("complementary", { name: "Step settings" });
    await expect(settings).toBeVisible();
    const nameInput = settings.getByLabel("Name");
    await nameInput.click();
    await expect(nameInput).toBeFocused();

    const addStepBtn = page.getByRole("button", { name: "Add step" });
    const addStepBox = await addStepBtn.boundingBox();
    expect(addStepBox).not.toBeNull();

    await page.keyboard.press("Control+k");
    await expect(palette).toBeVisible();

    // Backdrop covers "+ Add step" (not clickable while palette is open)
    const hitUnderPalette = await page.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return el?.closest("button")?.textContent ?? el?.className ?? "";
      },
      { x: addStepBox!.x + addStepBox!.width / 2, y: addStepBox!.y + addStepBox!.height / 2 },
    );
    expect(hitUnderPalette).not.toContain("Add step");

    // Click a group heading inside palette -> Escape closes only palette, settings stay visible & Name focused
    await palette.getByText("View", { exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);
    await expect(settings).toBeVisible();
    await expect(nameInput).toBeFocused();

    // Cursor in Name -> Ctrl+K -> Show shortcuts -> backdrop covers "+ Add step", click text, Escape
    // closes only shortcuts dialog, settings stay visible, and Name has focus again
    await page.keyboard.press("Control+k");
    await expect(palette).toBeVisible();
    await paletteSearch.fill("Show shortcuts");
    await page.keyboard.press("Enter");
    const shortcutsFromPalette = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(shortcutsFromPalette).toBeVisible();

    const hitUnderShortcuts = await page.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return el?.closest("button")?.textContent ?? el?.className ?? "";
      },
      { x: addStepBox!.x + addStepBox!.width / 2, y: addStepBox!.y + addStepBox!.height / 2 },
    );
    expect(hitUnderShortcuts).not.toContain("Add step");

    await shortcutsFromPalette.getByText("Open command palette").click();
    await page.keyboard.press("Escape");
    await expect(shortcutsFromPalette).toHaveCount(0);
    await expect(settings).toBeVisible();
    await expect(nameInput).toBeFocused();

    // 4. Typing "?" inside a text box types "?" and does NOT open shortcuts dialog
    await page.keyboard.type("?");
    await expect(nameInput).toHaveValue("Manual trigger?");
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toHaveCount(0);
    // Revert the text input back to "Manual trigger"
    await nameInput.fill("Manual trigger");
    await nameInput.press("Enter");

    // 5. Select a step, open palette, press Delete -> step count does not change
    await nodeByName(page, "Manual trigger").click();
    await page.keyboard.press("Control+k");
    await expect(palette).toBeVisible();
    await page.keyboard.press("Delete");
    await expect(page.locator(".react-flow__node")).toHaveCount(1);
    await page.keyboard.press("Escape");

    // 6. Theme: Dark changes the page theme
    await page.keyboard.press("Control+k");
    await paletteSearch.fill("Theme: Dark");
    await page.keyboard.press("Enter");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    // 7. Ctrl+Enter opens the test data popover and no run is started.
    //    Typing in test data, Ctrl+K, clicking a heading, then Escape keeps the popover open,
    //    preserves its text, and returns focus to the textarea.
    await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 10_000 });
    await nodeByName(page, "Manual trigger").click();
    await page.keyboard.press("Control+Enter");
    const runPopover = page.getByRole("dialog", { name: "Test data" });
    await expect(runPopover).toBeVisible();
    expect(page.url()).not.toContain("?run=");
    const testDataTextarea = runPopover.getByRole("textbox");
    await testDataTextarea.fill('{"keep": "me"}');
    await expect(testDataTextarea).toBeFocused();

    await page.keyboard.press("Control+k");
    await expect(palette).toBeVisible();
    await palette.getByText("View", { exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);
    await expect(runPopover).toBeVisible();
    await expect(testDataTextarea).toHaveValue('{"keep": "me"}');
    await expect(testDataTextarea).toBeFocused();

    // Holding Ctrl+K (repeated keydown events without keyup) opens the palette once and keeps it open
    await page.evaluate(() => {
      for (let i = 0; i < 4; i++) {
        document.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "k",
            ctrlKey: true,
            repeat: i > 0,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
    });
    await expect(palette).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);
    await expect(runPopover).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(runPopover).toHaveCount(0);

    // 8. ? on canvas opens the shortcuts dialog; Escape closes it
    await nodeByName(page, "Manual trigger").click();
    await page.keyboard.press("?");
    const shortcutsDialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(shortcutsDialog).toBeVisible();
    await expect(shortcutsDialog.getByText("Open command palette")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(shortcutsDialog).toHaveCount(0);

    // 9. "Open <step>" with two steps sharing the same name opens the correct one each
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });
    const loginRes = await request.post(`${API_URL}/api/v1/auth/login`, {
      data: { email: ownerEmail, password: TEST_PASSWORD },
    });
    expect(loginRes.status()).toBe(200);
    const { accessToken } = (await loginRes.json()) as { accessToken: string };

    const wsRes = await request.get(`${API_URL}/api/v1/workspaces`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const wsBody = (await wsRes.json()) as { items: Array<{ id: string; slug: string }> };
    const workspaceId = wsBody.items.find((w) => w.slug === slug)!.id;

    const wfRes = await request.get(
      `${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const wfBody = (await wfRes.json()) as { revision: number };

    const putRes = await request.put(
      `${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: {
          name: "Palette Flow",
          revision: wfBody.revision,
          graph: {
            nodes: [
              {
                id: "t1",
                type: "manualTrigger",
                name: "Start",
                parameters: {},
                position: { x: 40, y: 120 },
              },
              {
                id: "dup-1",
                type: "set",
                name: "Same",
                parameters: { values: { which: "first" }, keepInput: true },
                position: { x: 340, y: 80 },
              },
              {
                id: "dup-2",
                type: "set",
                name: "Same",
                parameters: { values: { which: "second" }, keepInput: true },
                position: { x: 340, y: 240 },
              },
            ],
            edges: [
              { source: "t1", sourceOutput: "main", target: "dup-1" },
              { source: "dup-1", sourceOutput: "main", target: "dup-2" },
            ],
          },
        },
      },
    );
    expect(putRes.status()).toBe(200);

    await page.reload();
    await expect(page.locator(".react-flow__node")).toHaveCount(3);

    await page.keyboard.press("Control+k");
    await paletteSearch.fill("Open Same");
    const openSameOptions = palette.getByRole("option", { name: "Open Same" });
    await expect(openSameOptions).toHaveCount(2);
    await openSameOptions.nth(0).click();
    await expect(settings.getByLabel("Value 1 value")).toHaveValue("first");
    await expect(settings.getByLabel("Name")).toBeFocused();

    await page.keyboard.press("Control+k");
    await paletteSearch.fill("Open Same");
    await palette.getByRole("option", { name: "Open Same" }).nth(1).click();
    await expect(settings.getByLabel("Value 1 value")).toHaveValue("second");
    await expect(settings.getByLabel("Name")).toBeFocused();

    // 10. Edit a step, then at once use "Go to Workflows"; reopen and verify edit saved
    await settings.getByLabel("Value 1 value").fill("saved-before-leave");
    await page.keyboard.press("Control+k");
    await paletteSearch.fill("Go to Workflows");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));

    await page.getByRole("link", { name: "Palette Flow" }).click();
    await expect(page).toHaveURL(workflowUrl);
    await page.keyboard.press("Control+k");
    await paletteSearch.fill("Open Same");
    await palette.getByRole("option", { name: "Open Same" }).nth(1).click();
    await expect(settings.getByLabel("Value 1 value")).toHaveValue("saved-before-leave");

    // 10b. "Open <step>" focus is one-shot: clicking another step and clicking back does NOT move
    //      focus into the settings panel, so Delete removes the step and Ctrl+Z restores it.
    await settings.getByLabel("Name").fill("Second step");
    await settings.getByLabel("Name").press("Enter");
    await page.keyboard.press("Control+k");
    await paletteSearch.fill("Open Second step");
    await page.keyboard.press("Enter");
    await expect(settings.getByLabel("Name")).toBeFocused();

    await nodeByName(page, "Start").click();
    await nodeByName(page, "Second step").click();
    const focusInSettings = await page.evaluate(() => {
      const panel = document.querySelector('[aria-label="Step settings"]');
      return Boolean(panel && panel.contains(document.activeElement));
    });
    expect(focusInSettings).toBe(false);
    await page.keyboard.press("Delete");
    await expect(nodeByName(page, "Second step")).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await expect(nodeByName(page, "Second step")).toBeVisible();

    // 10c. Run view: "Open <step>" focuses that step's button once; clicking another step and back
    //      does NOT move focus into the results panel.
    await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 10_000 });
    await page.getByRole("button", { name: "Run", exact: true }).click();
    const runDialog = page.getByRole("dialog", { name: "Test data" });
    await expect(runDialog).toBeVisible();
    await runDialog.getByRole("button", { name: "Run" }).click();
    await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
    await expect(page.getByRole("status")).toHaveText("Succeeded", { timeout: 20_000 });

    await page.keyboard.press("Control+k");
    await paletteSearch.fill("Open Second step");
    await page.keyboard.press("Enter");
    const resultsPanel = page.getByRole("complementary", { name: "Run results" });
    await expect(resultsPanel.getByRole("option", { name: /Second step/ })).toBeFocused();

    await nodeByName(page, "Start").click();
    await nodeByName(page, "Second step").click();
    const focusInResults = await page.evaluate(() => {
      const panel = document.querySelector('[aria-label="Run results"]');
      return Boolean(panel && panel.contains(document.activeElement));
    });
    expect(focusInResults).toBe(false);
    await page.getByRole("button", { name: "Close run" }).click();

    // 11. Invite a viewer and verify viewer sees no Add, Edit, or Run actions in the palette
    const inviteRes = await request.post(
      `${API_URL}/api/v1/workspaces/${workspaceId}/invitations`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: { email: viewerEmail, role: "viewer" },
      },
    );
    expect(inviteRes.status()).toBe(201);
    const { token: inviteToken } = (await inviteRes.json()) as { token: string };

    const viewerContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const viewerPage = await viewerContext.newPage();
    collectErrors(viewerPage, errors);
    try {
      await viewerPage.goto("/signup");
      await viewerPage.getByLabel("Display name").fill("Palette Viewer");
      await viewerPage.getByLabel("Email").fill(viewerEmail);
      await viewerPage.getByLabel("Password").fill(TEST_PASSWORD);
      await viewerPage.getByRole("button", { name: "Create account" }).click();
      await expect(
        viewerPage.getByRole("heading", { name: "Create your first workspace" }),
      ).toBeVisible();

      await viewerPage.goto(`/invite#${inviteToken}`);
      await viewerPage.getByRole("button", { name: "Accept invitation" }).click();
      await expect(viewerPage).toHaveURL(new RegExp(`/w/${slug}$`));

      await viewerPage.goto(workflowUrl);
      await expect(viewerPage.locator(".react-flow__node")).toHaveCount(3);

      await viewerPage.keyboard.press("Control+k");
      const viewerPalette = viewerPage.getByRole("dialog", { name: "Command palette" });
      await expect(viewerPalette).toBeVisible();
      await expect(viewerPalette.getByRole("group", { name: "Add step" })).toHaveCount(0);
      await expect(viewerPalette.getByRole("group", { name: "Edit" })).toHaveCount(0);
      await expect(viewerPalette.getByRole("group", { name: "Run" })).toHaveCount(0);
      await expect(viewerPalette.getByRole("option", { name: /Run workflow/ })).toHaveCount(0);
      await expect(viewerPalette.getByRole("group", { name: "View" })).toBeVisible();
      await expect(viewerPalette.getByRole("group", { name: "Navigate" })).toBeVisible();
      await expect(viewerPalette.getByRole("group", { name: "Help" })).toBeVisible();

      // Viewer "Open <step>" shows settings panel and focuses inside it (Close button)
      await viewerPalette.getByRole("combobox", { name: "Search commands" }).fill("Open Start");
      await viewerPage.keyboard.press("Enter");
      const viewerSettings = viewerPage.getByRole("complementary", { name: "Step settings" });
      await expect(viewerSettings).toBeVisible();
      await expect(
        viewerSettings.getByRole("button", { name: "Close step settings" }),
      ).toBeFocused();
    } finally {
      await viewerContext.close();
    }

    expect(errors).toEqual([]);
  } finally {
    await ownerContext.close();
  }
});
