import { expect, test, type Page } from "@playwright/test";

const TEST_PASSWORD = "correct-horse-battery";
const API_URL = process.env.FLOWLOOM_API_URL ?? "http://localhost:8080";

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

test("Phase 5 schema forms: HTTP request save/reload, single problem count, server URL check, POST/GET body memory, Ctrl+Z, no save on open, viewer disabled, Manual/Webhook", async ({
  browser,
  request,
}) => {
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const ownerEmail = `schema-owner-${unique}@example.com`;
  const viewerEmail = `schema-viewer-${unique}@example.com`;
  const slug = `schema-lab-${unique}`;
  const errors: string[] = [];

  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ownerContext.newPage();
  collectErrors(page, errors);

  try {
    // Sign up and create workspace
    await page.goto("/signup");
    await page.getByLabel("Display name").fill("Schema Owner");
    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByLabel("Password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();

    await page.getByLabel("Workspace name").fill(`Schema Lab ${unique}`);
    await page.getByLabel("Slug").fill(slug);
    await page.getByRole("button", { name: "Create workspace" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));

    // Create a blank workflow
    await page.getByRole("button", { name: "New workflow" }).first().click();
    const newDialog = page.getByRole("dialog", { name: "New workflow" });
    await newDialog.getByLabel("Workflow name").fill("Schema Flow");
    await newDialog.getByRole("button", { name: "Create" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));
    const workflowUrl = page.url();
    const workflowId = workflowUrl.split("/workflows/")[1]!;

    // Add Manual trigger, verify note
    await page.getByRole("button", { name: "Manual trigger", exact: true }).click();
    await expect(nodeByName(page, "Manual trigger")).toBeVisible();
    await nodeByName(page, "Manual trigger").click();
    const settings = page.getByRole("complementary", { name: "Step settings" });
    await expect(settings).toBeVisible();
    await expect(settings.getByText("Runs when you press Run. No settings needed.")).toBeVisible();

    // Add HTTP request step via Add step panel (auto-connects after selected Manual trigger)
    await page.getByRole("button", { name: "Add step" }).click();
    await page.getByRole("option", { name: /HTTP request/ }).click();
    await expect(nodeByName(page, "HTTP request")).toBeVisible();

    // 1. Empty URL shows ONE problem, not two (deduplicated with server PARAMETER_INVALID)
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("status")).toHaveText("1 problem", { timeout: 5_000 });

    // 2. Open HTTP request step and configure POST, header, query, body, timeout; reload and verify
    await nodeByName(page, "HTTP request").click();
    await expect(settings.getByLabel("Method")).toBeVisible();
    await settings.getByLabel("Method").selectOption("POST");
    await settings.getByLabel("URL").fill("https://api.example.com/items");
    await settings.getByRole("button", { name: "+ Add header" }).click();
    await settings.getByLabel("Header 1 name").fill("X-Api-Key");
    await settings.getByLabel("Header 1 value").fill("demo-header");
    await settings.getByRole("button", { name: "+ Add query" }).click();
    await settings.getByLabel("Query 1 name").fill("limit");
    await settings.getByLabel("Query 1 value").fill("25");
    await settings.getByLabel("Body (JSON)").fill('{"hello":"world"}');
    await settings.getByLabel("Timeout (seconds)").fill("15");

    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 5_000 });

    await page.reload();
    await expect(nodeByName(page, "HTTP request")).toBeVisible();
    await nodeByName(page, "HTTP request").click();
    await expect(settings.getByLabel("Method")).toHaveValue("POST");
    await expect(settings.getByLabel("URL")).toHaveValue("https://api.example.com/items");
    await expect(settings.getByLabel("Header 1 name")).toHaveValue("X-Api-Key");
    await expect(settings.getByLabel("Header 1 value")).toHaveValue("demo-header");
    await expect(settings.getByLabel("Query 1 name")).toHaveValue("limit");
    await expect(settings.getByLabel("Query 1 value")).toHaveValue("25");
    await expect(settings.getByLabel("Body (JSON)")).toHaveValue(/"hello":\s*"world"/);
    await expect(settings.getByLabel("Timeout (seconds)")).toHaveValue("15");

    // 3. Opening a step and waiting 2 seconds does not change the workflow's revision (check via API)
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

    const revBeforeRes = await request.get(
      `${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const revBefore = ((await revBeforeRes.json()) as { revision: number }).revision;
    await page.waitForTimeout(2_000);
    const revAfterRes = await request.get(
      `${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const revAfter = ((await revAfterRes.json()) as { revision: number }).revision;
    expect(revAfter).toBe(revBefore);

    // 4. http://my_host/items is caught by the server, appears in problems list, and blocks Run
    await settings.getByLabel("URL").fill("http://my_host/items");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("status")).toHaveText("1 problem", { timeout: 5_000 });
    await page.getByRole("button", { name: "1 problem" }).click();
    const problemsDialog = page.getByRole("dialog", { name: "Workflow problems" });
    await expect(
      problemsDialog.getByText("HTTP request: Enter a valid http or https URL"),
    ).toBeVisible();
    await problemsDialog.getByText("HTTP request: Enter a valid http or https URL").click();
    await expect(page.getByRole("button", { name: "Run", exact: true })).toBeDisabled();

    // Correcting URL returns status to Ready
    await settings.getByLabel("URL").fill("https://api.example.com/items");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 5_000 });
    await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled();

    // 5. Switch POST to GET and back: body text returns; Ctrl+Z after an edit restores old value
    await settings.getByLabel("Method").selectOption("GET");
    await expect(settings.getByLabel("Body (JSON)")).toHaveCount(0);
    await settings.getByLabel("Method").selectOption("POST");
    await expect(settings.getByLabel("Body (JSON)")).toHaveValue(/"hello":\s*"world"/);

    await settings.getByLabel("Timeout (seconds)").fill("22");
    await expect(settings.getByLabel("Timeout (seconds)")).toHaveValue("22");
    await nodeByName(page, "HTTP request").click();
    await page.keyboard.press("Control+z");
    await expect(settings.getByLabel("Timeout (seconds)")).toHaveValue("15");

    // 6. Webhook trigger still shows its address box
    await page.goto(`/w/${slug}`);
    await page.getByRole("button", { name: "New workflow" }).first().click();
    const whDialog = page.getByRole("dialog", { name: "New workflow" });
    await whDialog.getByLabel("Workflow name").fill("Webhook Check");
    await whDialog.getByRole("button", { name: "Create" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));
    await page.getByRole("button", { name: "Webhook trigger", exact: true }).click();
    await nodeByName(page, "Webhook").click();
    await expect(settings.getByRole("button", { name: "Create web address" })).toBeVisible();

    // 7. Viewer sees all HTTP request fields disabled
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
      await viewerPage.getByLabel("Display name").fill("Schema Viewer");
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
      await expect(nodeByName(viewerPage, "HTTP request")).toBeVisible();
      await viewerPage.keyboard.press("Control+k");
      const viewerPalette = viewerPage.getByRole("dialog", { name: "Command palette" });
      await viewerPalette
        .getByRole("combobox", { name: "Search commands" })
        .fill("Open HTTP request");
      await viewerPage.keyboard.press("Enter");
      const viewerSettings = viewerPage.getByRole("complementary", { name: "Step settings" });
      await expect(viewerSettings.getByLabel("Method")).toBeDisabled();
      await expect(viewerSettings.getByLabel("URL")).toBeDisabled();
      await expect(viewerSettings.getByLabel("Header 1 name")).toBeDisabled();
      await expect(viewerSettings.getByLabel("Header 1 value")).toBeDisabled();
      await expect(viewerSettings.getByLabel("Query 1 name")).toBeDisabled();
      await expect(viewerSettings.getByLabel("Query 1 value")).toBeDisabled();
      await expect(viewerSettings.getByLabel("Body (JSON)")).toBeDisabled();
      await expect(viewerSettings.getByLabel("Timeout (seconds)")).toBeDisabled();
      await expect(viewerSettings.getByLabel("Follow redirects")).toBeDisabled();
    } finally {
      await viewerContext.close();
    }

    expect(errors).toEqual([]);
  } finally {
    await ownerContext.close();
  }
});
