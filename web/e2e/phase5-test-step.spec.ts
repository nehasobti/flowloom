import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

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

interface SeededEnv {
  page: Page;
  close: () => Promise<void>;
  slug: string;
  workspaceId: string;
  workflowId: string;
  workflowUrl: string;
  accessToken: string;
  errors: string[];
}

async function setupWorkflow(
  browser: Browser,
  request: APIRequestContext,
  prefix: string,
  graph: unknown,
): Promise<SeededEnv> {
  const unique = `${Date.now()}${Math.floor(Math.random() * 10_000)}`;
  const ownerEmail = `${prefix}-owner-${unique}@example.com`;
  const slug = `${prefix}-${unique}`;
  const errors: string[] = [];

  const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const page = await context.newPage();
  collectErrors(page, errors);

  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Step Test Owner");
  await page.getByLabel("Email").fill(ownerEmail);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();

  await page.getByLabel("Workspace name").fill(`Test ${unique}`);
  await page.getByLabel("Slug").fill(slug);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));

  await page.getByRole("button", { name: "New workflow" }).first().click();
  const newDialog = page.getByRole("dialog", { name: "New workflow" });
  await newDialog.getByLabel("Workflow name").fill("Step Test Flow");
  await newDialog.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));
  const workflowUrl = page.url();
  const workflowId = workflowUrl.split("/workflows/")[1]!;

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
        name: "Step Test Flow",
        revision: wfBefore.revision,
        graph,
      },
    },
  );
  expect(putRes.status()).toBe(200);

  await page.reload();
  return {
    page,
    close: () => context.close(),
    slug,
    workspaceId,
    workflowId,
    workflowUrl,
    accessToken,
    errors,
  };
}

test("Phase 5 test step: Set with broken sibling, predecessor output handoff, If branch, empty Runs menu, and Undo unchanged", async ({
  browser,
  request,
}) => {
  const env = await setupWorkflow(browser, request, "ts-basic", {
    nodes: [
      {
        id: "n_broken_secret",
        type: "httpRequest",
        name: "Broken",
        parameters: { method: "GET", url: "not-a-valid-url", timeoutMs: 10000 },
        position: { x: 40, y: 260 },
      },
      {
        id: "n_set_secret",
        type: "set",
        name: "Tag",
        parameters: { values: { greeting: "Hi {{ $json.name }}", score: 80 }, keepInput: false },
        position: { x: 40, y: 80 },
      },
      {
        id: "n_if_secret",
        type: "if",
        name: "Check",
        parameters: { path: "score", operator: "greaterThan", value: 50 },
        position: { x: 340, y: 80 },
      },
    ],
    edges: [{ source: "n_set_secret", sourceOutput: "main", target: "n_if_secret" }],
  });
  const { page, errors } = env;

  try {
    await expect(nodeByName(page, "Tag")).toBeVisible();
    const undoBtn = page.getByRole("button", { name: "Undo" });
    await expect(undoBtn).toBeDisabled();

    // a. Test Set step despite broken sibling and no prior run
    await nodeByName(page, "Tag").click();
    const settings = page.getByRole("complementary", { name: "Step settings" });
    const testBtn = settings.getByRole("button", { name: "Test this step" });
    await expect(testBtn).toBeEnabled();
    await testBtn.click();

    const testDialog = page.getByRole("dialog", { name: "Test Tag" });
    await expect(testDialog).toBeVisible();
    await expect(
      testDialog.getByText("This runs the step for real. Other steps do not run."),
    ).toBeVisible();
    await testDialog.getByLabel("Sample input JSON").fill('{"name":"Ada"}');
    await testDialog.getByRole("button", { name: "Run test" }).click();
    await expect(testDialog).toHaveCount(0);

    const dataRegion = settings.getByRole("region", { name: "Data" });
    await expect(dataRegion.getByText(/From a test/)).toBeVisible({ timeout: 15_000 });
    await dataRegion.getByRole("button", { name: "Table" }).click();
    await expect(dataRegion.getByText("Hi Ada")).toBeVisible();

    // No step IDs on screen, Undo still disabled, Runs menu still empty
    const panelText = await settings.innerText();
    expect(panelText).not.toContain("n_set_secret");
    expect(panelText).not.toContain("n_broken_secret");
    expect(panelText).not.toContain("n_if_secret");
    await expect(undoBtn).toBeDisabled();

    await page.getByRole("button", { name: "Runs" }).click();
    await expect(page.getByText("No runs yet")).toBeVisible();
    await page.keyboard.press("Escape");

    // b & c. Open next step (Check): sample input is Tag's test output; running it shows branch taken
    await nodeByName(page, "Check").click();
    await settings.getByRole("button", { name: "Test this step" }).click();
    const ifDialog = page.getByRole("dialog", { name: "Test Check" });
    const ifInputText = await ifDialog.getByLabel("Sample input JSON").inputValue();
    expect(JSON.parse(ifInputText)).toEqual({ greeting: "Hi Ada", score: 80 });
    await ifDialog.getByRole("button", { name: "Run test" }).click();

    await expect(dataRegion.getByText("Took the true branch")).toBeVisible({ timeout: 15_000 });
    await expect(undoBtn).toBeDisabled();
    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 test step: SSRF block error on HTTP request and switching steps mid-test keeps result per step", async ({
  browser,
  request,
}) => {
  const env = await setupWorkflow(browser, request, "ts-http", {
    nodes: [
      {
        id: "n_http_secret",
        type: "httpRequest",
        name: "Call Local",
        parameters: {
          method: "GET",
          url: "http://127.0.0.1/secret",
          timeoutMs: 10000,
          followRedirects: true,
        },
        position: { x: 40, y: 80 },
      },
      {
        id: "n_set_a",
        type: "set",
        name: "Step A",
        parameters: { values: { done: "from-a" }, keepInput: false },
        position: { x: 40, y: 240 },
      },
      {
        id: "n_set_b",
        type: "set",
        name: "Step B",
        parameters: { values: { done: "from-b" }, keepInput: false },
        position: { x: 340, y: 240 },
      },
    ],
    edges: [],
  });
  const { page, errors } = env;

  try {
    await expect(nodeByName(page, "Call Local")).toBeVisible();
    const settings = page.getByRole("complementary", { name: "Step settings" });
    const dataRegion = settings.getByRole("region", { name: "Data" });

    // d. HTTP request to 127.0.0.1 shows "HTTP target address is blocked"
    await nodeByName(page, "Call Local").click();
    await settings.getByRole("button", { name: "Test this step" }).click();
    const httpDialog = page.getByRole("dialog", { name: "Test Call Local" });
    await httpDialog.getByRole("button", { name: "Run test" }).click();
    await expect(dataRegion.getByRole("alert")).toContainText("HTTP target address is blocked", {
      timeout: 15_000,
    });

    // f. Start a test on Step A and immediately switch to Step B: result stays only on Step A
    await nodeByName(page, "Step A").click();
    await settings.getByRole("button", { name: "Test this step" }).click();
    const aDialog = page.getByRole("dialog", { name: "Test Step A" });
    await aDialog.getByRole("button", { name: "Run test" }).click();
    await nodeByName(page, "Step B").click();

    await expect(dataRegion.getByText("from-a")).toHaveCount(0);
    await expect(dataRegion.getByText(/From a test/)).toHaveCount(0);

    await nodeByName(page, "Step A").click();
    await dataRegion.getByRole("tab", { name: "Output" }).click();
    await expect(dataRegion.getByText(/From a test/)).toBeVisible({ timeout: 15_000 });
    await dataRegion.getByRole("button", { name: "Table" }).click();
    await expect(dataRegion.getByText("from-a")).toBeVisible();

    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 test step: uses $node from loaded run and toggles Show run data / Show test result", async ({
  browser,
  request,
}) => {
  const env = await setupWorkflow(browser, request, "ts-source", {
    nodes: [
      {
        id: "n_start",
        type: "manualTrigger",
        name: "Start",
        parameters: {},
        position: { x: 40, y: 120 },
      },
      {
        id: "n_first",
        type: "set",
        name: "First",
        parameters: { values: { city: "Paris" }, keepInput: true },
        position: { x: 300, y: 120 },
      },
      {
        id: "n_second",
        type: "set",
        name: "Second",
        parameters: {
          values: { summary: '{{ $node["First"].json.city }}-{{ $json.tag }}' },
          keepInput: false,
        },
        position: { x: 560, y: 120 },
      },
    ],
    edges: [
      { source: "n_start", sourceOutput: "main", target: "n_first" },
      { source: "n_first", sourceOutput: "main", target: "n_second" },
    ],
  });
  const { page, errors } = env;

  try {
    await expect(nodeByName(page, "Second")).toBeVisible();

    // Run full workflow first so First's output is in the loaded run
    await page.getByRole("button", { name: "Run", exact: true }).click();
    const runDialog = page.getByRole("dialog", { name: "Test data" });
    await runDialog.getByRole("textbox").fill('{"tag":"fromRun"}');
    await runDialog.getByRole("button", { name: "Run" }).click();
    await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
    await expect(page.getByRole("status")).toHaveText("Succeeded", { timeout: 15_000 });
    await page.getByRole("button", { name: "Close run" }).click();
    await expect(page).not.toHaveURL(/\?run=/);

    // e. Test Second with sample input {"tag":"fromTest"} -> uses $node["First"].json.city ("Paris")
    await nodeByName(page, "Second").click();
    const settings = page.getByRole("complementary", { name: "Step settings" });
    const dataRegion = settings.getByRole("region", { name: "Data" });

    await settings.getByRole("button", { name: "Test this step" }).click();
    const testDialog = page.getByRole("dialog", { name: "Test Second" });
    await testDialog.getByLabel("Sample input JSON").fill('{"tag":"fromTest"}');
    await testDialog.getByRole("button", { name: "Run test" }).click();

    await expect(dataRegion.getByText(/From a test/)).toBeVisible({ timeout: 15_000 });
    await dataRegion.getByRole("button", { name: "Table" }).click();
    await expect(dataRegion.getByText("Paris-fromTest")).toBeVisible();

    // Toggle to run data and back to test result
    await dataRegion.getByRole("button", { name: "Show run data" }).click();
    await expect(dataRegion.getByText("Paris-fromRun")).toBeVisible();
    await dataRegion.getByRole("button", { name: "Show test result" }).click();
    await expect(dataRegion.getByText("Paris-fromTest")).toBeVisible();

    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 test step: viewer does not see Test this step button", async ({
  browser,
  request,
}) => {
  const env = await setupWorkflow(browser, request, "ts-viewer", {
    nodes: [
      {
        id: "n_set",
        type: "set",
        name: "Tag",
        parameters: { values: { a: 1 } },
        position: { x: 100, y: 100 },
      },
    ],
    edges: [],
  });
  const { slug, workspaceId, workflowUrl, accessToken, errors } = env;
  const viewerEmail = `ts-viewer-${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`;

  try {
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
      await viewerPage.getByLabel("Display name").fill("Step Test Viewer");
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
      await expect(nodeByName(viewerPage, "Tag")).toBeVisible();
      await viewerPage.keyboard.press("Control+k");
      const palette = viewerPage.getByRole("dialog", { name: "Command palette" });
      await palette.getByRole("combobox", { name: "Search commands" }).fill("Open Tag");
      await viewerPage.keyboard.press("Enter");

      const viewerSettings = viewerPage.getByRole("complementary", { name: "Step settings" });
      await expect(viewerSettings).toBeVisible();
      await expect(viewerSettings.getByRole("button", { name: "Test this step" })).toHaveCount(0);
    } finally {
      await viewerContext.close();
    }

    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 test step: test box is fully visible at 1024x768 with long step name and error", async ({
  browser,
  request,
}) => {
  const longName = "Very long step name that should wrap cleanly inside the test input dialog";
  const env = await setupWorkflow(browser, request, "ts-box-vis", {
    nodes: [
      {
        id: "n_long",
        type: "set",
        name: longName,
        parameters: { values: { ok: true } },
        position: { x: 100, y: 100 },
      },
    ],
    edges: [],
  });
  const { page, errors } = env;

  try {
    await expect(nodeByName(page, longName)).toBeVisible();
    await nodeByName(page, longName).click();
    const settings = page.getByRole("complementary", { name: "Step settings" });
    await settings.getByRole("button", { name: "Test this step" }).click();

    const dialog = page.getByRole("dialog", { name: `Test ${longName}` });
    await expect(dialog).toBeVisible();

    // Trigger a validation error so the box is at full height with error shown
    await dialog.getByLabel("Sample input JSON").fill("{bad json");
    await dialog.getByRole("button", { name: "Run test" }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();

    const check = await dialog.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const titleEl = el.querySelector("h2");
      const titleRect = titleEl?.getBoundingClientRect();
      const inset = 6;
      const points = [
        { name: "top-left", x: rect.left + inset, y: rect.top + inset },
        { name: "top-right", x: rect.right - inset, y: rect.top + inset },
        { name: "bottom-left", x: rect.left + inset, y: rect.bottom - inset },
        { name: "bottom-right", x: rect.right - inset, y: rect.bottom - inset },
      ];
      if (titleRect) {
        points.push({
          name: "title",
          x: titleRect.left + Math.min(12, titleRect.width / 2),
          y: titleRect.top + titleRect.height / 2,
        });
      }
      const results = points.map((pt) => {
        const hit = document.elementFromPoint(pt.x, pt.y);
        return { name: pt.name, inside: Boolean(hit && (hit === el || el.contains(hit))) };
      });
      return {
        results,
        rect: {
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
        },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        scrollWidth: document.documentElement.scrollWidth,
      };
    });

    expect(check.rect.left).toBeGreaterThanOrEqual(0);
    expect(check.rect.top).toBeGreaterThanOrEqual(0);
    expect(check.rect.right).toBeLessThanOrEqual(check.viewport.width);
    expect(check.rect.bottom).toBeLessThanOrEqual(check.viewport.height);
    expect(check.scrollWidth).toBeLessThanOrEqual(check.viewport.width);
    for (const pt of check.results) {
      expect(pt.inside, `point ${pt.name} should hit the dialog`).toBe(true);
    }

    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 test step: starting tests on two steps back-to-back completes both independently", async ({
  browser,
  request,
}) => {
  const env = await setupWorkflow(browser, request, "ts-two", {
    nodes: [
      {
        id: "n_two_a",
        type: "set",
        name: "Step Alpha",
        parameters: { values: { result: "alpha-ok" }, keepInput: false },
        position: { x: 80, y: 100 },
      },
      {
        id: "n_two_b",
        type: "set",
        name: "Step Beta",
        parameters: { values: { result: "beta-ok" }, keepInput: false },
        position: { x: 360, y: 100 },
      },
    ],
    edges: [],
  });
  const { page, errors } = env;

  try {
    await expect(nodeByName(page, "Step Alpha")).toBeVisible();
    const settings = page.getByRole("complementary", { name: "Step settings" });
    const dataRegion = settings.getByRole("region", { name: "Data" });

    // Start test on Step Alpha
    await nodeByName(page, "Step Alpha").click();
    await settings.getByRole("button", { name: "Test this step" }).click();
    await page
      .getByRole("dialog", { name: "Test Step Alpha" })
      .getByRole("button", { name: "Run test" })
      .click();

    // Immediately start test on Step Beta without waiting for Alpha to finish
    await nodeByName(page, "Step Beta").click();
    await settings.getByRole("button", { name: "Test this step" }).click();
    await page
      .getByRole("dialog", { name: "Test Step Beta" })
      .getByRole("button", { name: "Run test" })
      .click();

    // Beta shows its own result
    await expect(dataRegion.getByText(/From a test/)).toBeVisible({ timeout: 15_000 });
    await dataRegion.getByRole("button", { name: "Table" }).click();
    await expect(dataRegion.getByText("beta-ok")).toBeVisible();

    // Switch back to Alpha: Alpha also finished and shows its own result
    await nodeByName(page, "Step Alpha").click();
    await expect(dataRegion.getByText(/From a test/)).toBeVisible({ timeout: 15_000 });
    await dataRegion.getByRole("button", { name: "Table" }).click();
    await expect(dataRegion.getByText("alpha-ok")).toBeVisible();

    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});
