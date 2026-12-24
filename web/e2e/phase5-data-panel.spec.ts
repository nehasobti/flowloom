import { expect, test, type Locator, type Page } from "@playwright/test";

const TEST_PASSWORD = "correct-horse-battery";
const API_URL = process.env.FLOWLOOM_API_URL ?? "http://localhost:8080";
const DATA_FIELD_DRAG_MIME = "application/x-flowloom-data-field";

function collectErrors(page: Page, errors: string[]): void {
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
}

function nodeByName(page: Page, name: string) {
  return page.locator(".react-flow__node").filter({ hasText: name });
}

/**
 * Simulates an HTML5 drag from a DataPanel field button to a target input using only the
 * application's custom MIME type (never text/plain), mirroring DataPanel.onDragStart.
 */
async function dragFieldTo(page: Page, sourceButton: Locator, targetInput: Locator): Promise<void> {
  const sourceHandle = await sourceButton.elementHandle();
  const targetHandle = await targetInput.elementHandle();
  if (!sourceHandle || !targetHandle) {
    throw new Error("Could not resolve drag source or drop target element");
  }
  await page.evaluate(
    ([src, dst, mime]) => {
      const dt = new DataTransfer();
      const dragStart = new DragEvent("dragstart", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      });
      src.dispatchEvent(dragStart);
      if (!dt.getData(mime)) {
        throw new Error(`Expected dragstart to populate ${mime}`);
      }
      if (dt.types.includes("text/plain")) {
        throw new Error("DataPanel drag must never populate text/plain");
      }
      const dragOver = new DragEvent("dragover", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      });
      dst.dispatchEvent(dragOver);
      const drop = new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      });
      dst.dispatchEvent(drop);
      const dragEnd = new DragEvent("dragend", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      });
      src.dispatchEvent(dragEnd);
    },
    [sourceHandle, targetHandle, DATA_FIELD_DRAG_MIME] as const,
  );
}

test("Phase 5 data panel: drag/click insert, preview & re-run, earlier step, If fieldPath, Name/Key guard, Ctrl+Z, Load last run, viewer, GET remove body, and 1024x768 layout", async ({
  browser,
  request,
}) => {
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const ownerEmail = `data-owner-${unique}@example.com`;
  const viewerEmail = `data-viewer-${unique}@example.com`;
  const slug = `data-lab-${unique}`;
  const errors: string[] = [];

  const ownerContext = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const page = await ownerContext.newPage();
  collectErrors(page, errors);

  try {
    // Sign up and create workspace
    await page.goto("/signup");
    await page.getByLabel("Display name").fill("Data Owner");
    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByLabel("Password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();

    await page.getByLabel("Workspace name").fill(`Data Lab ${unique}`);
    await page.getByLabel("Slug").fill(slug);
    await page.getByRole("button", { name: "Create workspace" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));

    // Create a blank workflow
    await page.getByRole("button", { name: "New workflow" }).first().click();
    const newDialog = page.getByRole("dialog", { name: "New workflow" });
    await newDialog.getByLabel("Workflow name").fill("Data Panel Flow");
    await newDialog.getByRole("button", { name: "Create" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));
    const workflowUrl = page.url();
    const workflowId = workflowUrl.split("/workflows/")[1]!;

    // Seed a Manual -> Set 1 -> Set 2 -> If graph via API so we have clean IDs to assert never appear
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

    const wfBefore = (await (
      await request.get(`${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
    ).json()) as { revision: number };

    const putInitial = await request.put(
      `${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: {
          name: "Data Panel Flow",
          revision: wfBefore.revision,
          graph: {
            nodes: [
              {
                id: "n_trigger_secret_id",
                type: "manualTrigger",
                name: "Start",
                parameters: {},
                position: { x: 40, y: 120 },
              },
              {
                id: "n_set1_secret_id",
                type: "set",
                name: "Format",
                parameters: {
                  values: { city: "", greeting: "" },
                  keepInput: true,
                },
                position: { x: 320, y: 120 },
              },
              {
                id: "n_set2_secret_id",
                type: "set",
                name: "Summary",
                parameters: {
                  values: { origin: "placeholder" },
                  keepInput: true,
                },
                position: { x: 600, y: 120 },
              },
              {
                id: "n_if_secret_id",
                type: "if",
                name: "Check city",
                parameters: { path: "placeholder", operator: "equals", value: "Paris" },
                position: { x: 880, y: 120 },
              },
            ],
            edges: [
              { source: "n_trigger_secret_id", sourceOutput: "main", target: "n_set1_secret_id" },
              { source: "n_set1_secret_id", sourceOutput: "main", target: "n_set2_secret_id" },
              { source: "n_set2_secret_id", sourceOutput: "main", target: "n_if_secret_id" },
            ],
          },
        },
      },
    );
    expect(putInitial.status()).toBe(200);

    await page.reload();
    await expect(nodeByName(page, "Format")).toBeVisible();

    // 1. Run workflow with nested data and a key containing a space, then close run view
    await page.getByRole("button", { name: "Run", exact: true }).click();
    const runDialog = page.getByRole("dialog", { name: "Test data" });
    await runDialog
      .getByRole("textbox")
      .fill('{"customer": {"city": "Paris"}, "first name": "Dana"}');
    await runDialog.getByRole("button", { name: "Run" }).click();
    await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
    await expect(page.getByRole("status")).toHaveText(/Succeeded|Failed/, { timeout: 20_000 });
    await page.getByRole("button", { name: "Close run" }).click();
    await expect(page).not.toHaveURL(/\?run=/);

    // 2. Open Format settings and open Data panel; check 1024x768 dual visibility & no step IDs on screen
    await nodeByName(page, "Format").click();
    const settings = page.getByRole("complementary", { name: "Step settings" });
    await expect(settings).toBeVisible();

    const dataToggle = settings.getByRole("button", { name: /^Data/ });
    await expect(dataToggle).toHaveAttribute("aria-expanded", "false");
    await dataToggle.click();
    await expect(dataToggle).toHaveAttribute("aria-expanded", "true");

    const dataRegion = settings.getByRole("region", { name: "Data" });
    const value1Input = settings.getByLabel("Value 1 value");
    await expect(value1Input).toBeVisible();
    await expect(dataRegion.getByRole("button", { name: "Expand customer" })).toBeVisible();

    // Verify at 1024x768 both a setting and the open Data area are simultaneously inside viewport
    const settingBox = await value1Input.boundingBox();
    const dataBox = await dataRegion.boundingBox();
    expect(settingBox).not.toBeNull();
    expect(dataBox).not.toBeNull();
    expect(settingBox!.y).toBeGreaterThanOrEqual(0);
    expect(settingBox!.y + settingBox!.height).toBeLessThanOrEqual(768);
    expect(dataBox!.y).toBeGreaterThanOrEqual(settingBox!.y + settingBox!.height - 2);
    expect(dataBox!.y + dataBox!.height).toBeLessThanOrEqual(768);

    // Step IDs must never appear on screen
    const panelText = await settings.innerText();
    expect(panelText).not.toContain("n_trigger_secret_id");
    expect(panelText).not.toContain("n_set1_secret_id");

    // 3. Expand customer and drag $json.customer.city into Value 1 value (city)
    await dataRegion.getByRole("button", { name: "Expand customer" }).click();
    const cityInsertBtn = dataRegion.getByRole("button", {
      name: "Insert $json.customer.city",
    });
    await expect(cityInsertBtn).toBeVisible();
    await dragFieldTo(page, cityInsertBtn, value1Input);
    await expect(value1Input).toHaveValue("{{ $json.customer.city }}");

    // Dragging a field over Name or a key input changes nothing
    const nameInput = settings.getByLabel("Name", { exact: true });
    const key1Input = settings.getByLabel("Value 1 key");
    await dragFieldTo(page, cityInsertBtn, nameInput);
    await expect(nameInput).toHaveValue("Format");
    await dragFieldTo(page, cityInsertBtn, key1Input);
    await expect(key1Input).toHaveValue("city");

    // 4. Click $json["first name"] into Value 2 value (greeting)
    const value2Input = settings.getByLabel("Value 2 value");
    await value2Input.click();
    await value2Input.fill("Hi ");
    await dataRegion.getByRole("button", { name: 'Insert $json["first name"]' }).click();
    await expect(value2Input).toHaveValue('Hi {{ $json["first name"] }}');

    // Preview shows the real values from the run
    await expect(settings.getByText("Preview: Paris")).toBeVisible({ timeout: 5_000 });
    await expect(settings.getByText("Preview: Hi Dana")).toBeVisible({ timeout: 5_000 });

    // 5. One Ctrl+Z on the canvas removes the last insert (restores "Hi ")
    await page.locator(".react-flow__pane").click({ position: { x: 300, y: 20 } });
    await page.keyboard.press("Control+z");
    await nodeByName(page, "Format").click();
    await expect(settings.getByLabel("Value 2 value")).toHaveValue("Hi ");

    // Re-insert $json["first name"] so both values are present for the next run
    await settings.getByLabel("Value 2 value").click();
    await dataRegion.getByRole("button", { name: 'Insert $json["first name"]' }).click();
    await expect(settings.getByLabel("Value 2 value")).toHaveValue('Hi {{ $json["first name"] }}');

    // 6. Insert a field from an earlier step ("Start") into Summary
    await nodeByName(page, "Summary").click();
    const summaryVal = settings.getByLabel("Value 1 value");
    await summaryVal.click();
    await summaryVal.fill("");
    await dataRegion.getByLabel("From").selectOption({ label: "Start" });
    await dataRegion.getByRole("button", { name: "Expand customer" }).click();
    await dataRegion
      .getByRole("button", { name: 'Insert $node["Start"].json.customer.city' })
      .click();
    await expect(summaryVal).toHaveValue('{{ $node["Start"].json.customer.city }}');

    // 7. Drag a field into If "Field": plain path without {{ }} is saved
    await nodeByName(page, "Check city").click();
    const ifFieldInput = settings.getByLabel("Field");
    await dataRegion.getByRole("button", { name: "Expand customer" }).click();
    await dragFieldTo(
      page,
      dataRegion.getByRole("button", { name: "Insert $json.customer.city" }),
      ifFieldInput,
    );
    await expect(ifFieldInput).toHaveValue("customer.city");

    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 5_000 });

    // 8. Run again and verify Format output has both resolved values and Summary has earlier-step value
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await runDialog.getByRole("button", { name: "Run" }).click();
    await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
    await expect(page.getByRole("status")).toHaveText(/Succeeded|Failed/, { timeout: 20_000 });

    const resultsPanel = page.getByRole("complementary", { name: "Run results" });
    await resultsPanel.getByRole("option", { name: /Format/ }).click();
    await expect(resultsPanel.getByText('"Paris"').first()).toBeVisible();
    await expect(resultsPanel.getByText('"Hi Dana"').first()).toBeVisible();
    await resultsPanel.getByRole("option", { name: /Check city/ }).click();
    await expect(resultsPanel.getByText("Took the true branch")).toBeVisible();
    await page.getByRole("button", { name: "Close run" }).click();

    // 9. Reload the page: "Load last run" loads the data without changing URL to ?run=
    await page.reload();
    await expect(nodeByName(page, "Format")).toBeVisible();
    await nodeByName(page, "Format").click();
    await expect(dataRegion.getByRole("button", { name: "Load last run" })).toBeVisible();
    await dataRegion.getByRole("button", { name: "Load last run" }).click();
    await expect(dataRegion.getByRole("button", { name: "Expand customer" })).toBeVisible({
      timeout: 5_000,
    });
    await expect(page).not.toHaveURL(/\?run=/);

    // 10. GET request with a stored body: "Remove Body (JSON)" makes status "Ready"
    const wfBeforeGet = (await (
      await request.get(`${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
    ).json()) as {
      revision: number;
      graph: { nodes: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>> };
    };
    const putGetBody = await request.put(
      `${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: {
          name: "Data Panel Flow",
          revision: wfBeforeGet.revision,
          graph: {
            nodes: [
              ...wfBeforeGet.graph.nodes,
              {
                id: "n_http_secret_id",
                type: "httpRequest",
                name: "Fetch",
                parameters: {
                  method: "GET",
                  url: "https://api.example.com/items",
                  body: { leftover: true },
                  timeoutMs: 10000,
                  followRedirects: true,
                },
                position: { x: 1160, y: 120 },
              },
            ],
            edges: [
              ...wfBeforeGet.graph.edges,
              { source: "n_if_secret_id", sourceOutput: "true", target: "n_http_secret_id" },
            ],
          },
        },
      },
    );
    expect(putGetBody.status()).toBe(200);

    await page.reload();
    await expect(page.getByRole("status")).toHaveText("1 problem", { timeout: 5_000 });
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await palette.getByRole("combobox", { name: "Search commands" }).fill("Open Fetch");
    await page.keyboard.press("Enter");
    await expect(settings.getByText("Body is only allowed for POST, PUT, or PATCH")).toBeVisible();
    await settings.getByRole("button", { name: "Remove Body (JSON)" }).click();
    await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 5_000 });
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });

    // 11. Viewer sees the data but cannot insert
    const inviteRes = await request.post(
      `${API_URL}/api/v1/workspaces/${workspaceId}/invitations`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: { email: viewerEmail, role: "viewer" },
      },
    );
    expect(inviteRes.status()).toBe(201);
    const { token: inviteToken } = (await inviteRes.json()) as { token: string };

    const viewerContext = await browser.newContext({ viewport: { width: 1024, height: 768 } });
    const viewerPage = await viewerContext.newPage();
    collectErrors(viewerPage, errors);
    try {
      await viewerPage.goto("/signup");
      await viewerPage.getByLabel("Display name").fill("Data Viewer");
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
      await expect(nodeByName(viewerPage, "Format")).toBeVisible();
      await viewerPage.keyboard.press("Control+k");
      const viewerPalette = viewerPage.getByRole("dialog", { name: "Command palette" });
      await viewerPalette.getByRole("combobox", { name: "Search commands" }).fill("Open Format");
      await viewerPage.keyboard.press("Enter");

      const viewerSettings = viewerPage.getByRole("complementary", { name: "Step settings" });
      await viewerSettings.getByRole("button", { name: /^Data/ }).click();
      const viewerData = viewerSettings.getByRole("region", { name: "Data" });
      await viewerData.getByRole("button", { name: "Load last run" }).click();
      await expect(viewerData.getByText("customer")).toBeVisible({ timeout: 5_000 });
      await expect(viewerData.getByRole("button", { name: /^Insert / })).toHaveCount(0);
    } finally {
      await viewerContext.close();
    }

    expect(errors).toEqual([]);
  } finally {
    await ownerContext.close();
  }
});

test("Phase 5 data panel Fix 1: native Ctrl+Z after click/drag/suggestion/If inserts, JSON body expression insert, and app Undo/Redo", async ({
  browser,
  request,
}) => {
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const ownerEmail = `data-fix1-${unique}@example.com`;
  const slug = `data-fix1-${unique}`;
  const errors: string[] = [];

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  collectErrors(page, errors);

  try {
    await page.goto("/signup");
    await page.getByLabel("Display name").fill("Fix1 Owner");
    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByLabel("Password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();

    await page.getByLabel("Workspace name").fill(`Fix1 Lab ${unique}`);
    await page.getByLabel("Slug").fill(slug);
    await page.getByRole("button", { name: "Create workspace" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));

    await page.getByRole("button", { name: "New workflow" }).first().click();
    const newDialog = page.getByRole("dialog", { name: "New workflow" });
    await newDialog.getByLabel("Workflow name").fill("Fix1 Flow");
    await newDialog.getByRole("button", { name: "Create" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));
    const workflowId = page.url().split("/workflows/")[1]!;

    const loginRes = await request.post(`${API_URL}/api/v1/auth/login`, {
      data: { email: ownerEmail, password: TEST_PASSWORD },
    });
    const { accessToken } = (await loginRes.json()) as { accessToken: string };
    const wsRes = await request.get(`${API_URL}/api/v1/workspaces`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const wsBody = (await wsRes.json()) as { items: Array<{ id: string; slug: string }> };
    const workspaceId = wsBody.items.find((w) => w.slug === slug)!.id;
    const wfBefore = (await (
      await request.get(`${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
    ).json()) as { revision: number };

    const putRes = await request.put(
      `${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: {
          name: "Fix1 Flow",
          revision: wfBefore.revision,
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
                id: "tag1",
                type: "set",
                name: "Tag",
                parameters: { values: { city: "", note: "" }, keepInput: true },
                position: { x: 320, y: 120 },
              },
              {
                id: "if1",
                type: "if",
                name: "Check",
                parameters: { path: "oldField", operator: "equals", value: "Paris" },
                position: { x: 600, y: 120 },
              },
              {
                id: "http1",
                type: "httpRequest",
                name: "Post",
                parameters: {
                  method: "POST",
                  url: "http://127.0.0.1/items",
                  body: { a: "ok" },
                  timeoutMs: 10000,
                  followRedirects: true,
                },
                position: { x: 880, y: 120 },
              },
            ],
            edges: [
              { source: "t1", sourceOutput: "main", target: "tag1" },
              { source: "tag1", sourceOutput: "main", target: "if1" },
              { source: "if1", sourceOutput: "false", target: "http1" },
            ],
          },
        },
      },
    );
    expect(putRes.status()).toBe(200);

    await page.reload();
    await expect(nodeByName(page, "Tag")).toBeVisible();

    // Run once with nested data and a key containing a space, then close run view
    await page.getByRole("button", { name: "Run", exact: true }).click();
    const runDialog = page.getByRole("dialog", { name: "Test data" });
    await runDialog
      .getByRole("textbox")
      .fill('{"customer": {"city": "Paris"}, "first name": "Dana"}');
    await runDialog.getByRole("button", { name: "Run" }).click();
    await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
    await expect(page.getByRole("status")).toHaveText(/Succeeded|Failed/, { timeout: 20_000 });
    await page.getByRole("button", { name: "Close run" }).click();

    await nodeByName(page, "Tag").click();
    const settings = page.getByRole("complementary", { name: "Step settings" });
    await settings.getByRole("button", { name: /^Data/ }).click();
    const dataRegion = settings.getByRole("region", { name: "Data" });
    await dataRegion.getByRole("button", { name: "Expand customer" }).click();
    const cityBtn = dataRegion.getByRole("button", { name: "Insert $json.customer.city" });

    // a. Type "Hey ", click-insert, Ctrl+Z -> "Hey ". More Ctrl+Z presses never bring the path back.
    const val1 = settings.getByLabel("Value 1 value");
    await val1.click();
    await page.keyboard.type("Hey ");
    await cityBtn.click();
    await expect(val1).toHaveValue("Hey {{ $json.customer.city }}");
    await page.keyboard.press("Control+z");
    await expect(val1).toHaveValue("Hey ");
    await page.keyboard.press("Control+z");
    expect(await val1.inputValue()).not.toContain("$json.customer.city");
    await page.keyboard.press("Control+z");
    expect(await val1.inputValue()).not.toContain("$json.customer.city");

    // b. Type "Hey ", insert, type "abc", then press Ctrl+Z until empty: path is never duplicated.
    await val1.click();
    await val1.fill("");
    await page.keyboard.type("Hey ");
    await cityBtn.click();
    await expect(val1).toHaveValue("Hey {{ $json.customer.city }}");
    await page.keyboard.type("abc");
    await expect(val1).toHaveValue("Hey {{ $json.customer.city }}abc");
    for (let i = 0; i < 20; i++) {
      const current = await val1.inputValue();
      const occurrences = current.split("$json.customer.city").length - 1;
      expect(occurrences).toBeLessThanOrEqual(1);
      if (current === "") {
        break;
      }
      await page.keyboard.press("Control+z");
    }
    await expect(val1).toHaveValue("");

    // c. Accept a suggestion, Ctrl+Z -> text from before suggestion was accepted.
    const val2 = settings.getByLabel("Value 2 value");
    await val2.click();
    await page.keyboard.type("Hi {{ up");
    await expect(page.getByRole("listbox", { name: "Expression suggestions" })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(val2).toHaveValue("Hi {{ upper() }}");
    await page.keyboard.press("Control+z");
    await expect(val2).toHaveValue("Hi {{ up");

    // f. Drag a field into a text setting, Ctrl+Z -> old value.
    await val2.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("Before ");
    await dragFieldTo(page, cityBtn, val2);
    await expect(val2).toHaveValue("Before {{ $json.customer.city }}");
    await page.keyboard.press("Control+z");
    await expect(val2).toHaveValue("Before ");

    // g. Insert, app Undo button -> removed; Redo button -> back.
    await val2.click();
    await cityBtn.click();
    await expect(val2).toHaveValue("Before {{ $json.customer.city }}");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(settings.getByLabel("Value 2 value")).toHaveValue("Before ");
    await page.getByRole("button", { name: "Redo" }).click();
    await expect(settings.getByLabel("Value 2 value")).toHaveValue(
      "Before {{ $json.customer.city }}",
    );

    // d. Insert into If "Field", Ctrl+Z -> old value.
    await nodeByName(page, "Check").click();
    const ifField = settings.getByLabel("Field");
    await expect(ifField).toHaveValue("oldField");
    await ifField.click();
    await dataRegion.getByRole("button", { name: "Expand customer" }).click();
    await dataRegion.getByRole("button", { name: "Insert $json.customer.city" }).click();
    await expect(ifField).toHaveValue("customer.city");
    await page.keyboard.press("Control+z");
    await expect(ifField).toHaveValue("oldField");

    // e. Insert inside {{ upper() }} in HTTP Body -> exact text from point 1 and no error.
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await palette.getByRole("combobox", { name: "Search commands" }).fill("Open Post");
    await page.keyboard.press("Enter");
    const bodyInput = settings.getByLabel("Body (JSON)");
    await bodyInput.click();
    await bodyInput.fill('{"a":"{{ upper() }}"}');
    const bodyHandle = await bodyInput.elementHandle();
    await page.evaluate((el) => {
      const textarea = el as HTMLTextAreaElement;
      const pos = textarea.value.indexOf(")");
      textarea.focus();
      textarea.setSelectionRange(pos, pos);
    }, bodyHandle);
    await bodyInput.dispatchEvent("click");

    await dataRegion.getByLabel("From").selectOption({ label: "Tag" });
    await dataRegion
      .getByRole("button", { name: 'Insert $node["Tag"].json["first name"]' })
      .click();
    await expect(bodyInput).toHaveValue(
      '{"a":"{{ upper($node[\\"Tag\\"].json[\\"first name\\"]) }}"}',
    );
    await expect(settings.getByText("Enter valid JSON")).toHaveCount(0);
    await expect(settings.getByText("Close the expression with }}")).toHaveCount(0);

    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
