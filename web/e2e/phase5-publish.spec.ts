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

async function assertNoStepIdsOnScreen(page: Page, stepIds: string[]): Promise<void> {
  const bodyText = await page.locator("body").innerText();
  for (const id of stepIds) {
    expect(bodyText, `step ID ${id} must not appear on screen`).not.toContain(id);
  }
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

async function setupSignedInWorkspace(
  browser: Browser,
  request: APIRequestContext,
  prefix: string,
  workflowName: string,
  graph?: unknown,
  viewport = { width: 1280, height: 800 },
): Promise<SeededEnv> {
  const unique = `${Date.now()}${Math.floor(Math.random() * 10_000)}`;
  const ownerEmail = `${prefix}-owner-${unique}@example.com`;
  const slug = `${prefix}-${unique}`;
  const errors: string[] = [];

  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  collectErrors(page, errors);

  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Publish Owner");
  await page.getByLabel("Email").fill(ownerEmail);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();

  await page.getByLabel("Workspace name").fill(`Publish ${unique}`);
  await page.getByLabel("Slug").fill(slug);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));

  const loginRes = await request.post(`${API_URL}/api/v1/auth/login`, {
    data: { email: ownerEmail, password: TEST_PASSWORD },
  });
  const { accessToken } = (await loginRes.json()) as { accessToken: string };
  const wsRes = await request.get(`${API_URL}/api/v1/workspaces`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const wsBody = (await wsRes.json()) as { items: Array<{ id: string; slug: string }> };
  const workspaceId = wsBody.items.find((w) => w.slug === slug)!.id;

  const createWfRes = await request.post(`${API_URL}/api/v1/workspaces/${workspaceId}/workflows`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: { name: workflowName },
  });
  expect(createWfRes.status()).toBe(201);
  const createdWf = (await createWfRes.json()) as { id: string; revision: number };
  const workflowId = createdWf.id;

  if (graph) {
    const putRes = await request.put(
      `${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: { name: workflowName, revision: createdWf.revision, graph },
      },
    );
    expect(putRes.status()).toBe(200);
  }

  const workflowUrl = `/w/${slug}/workflows/${workflowId}`;
  await page.goto(workflowUrl);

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

test("Phase 5 publish (a, b): unpublished webhook returns 409; live calls run published version even after draft edits", async ({
  browser,
  request,
}) => {
  const env = await setupSignedInWorkspace(browser, request, "pub-live", "Webhook Live Flow");
  const { page, errors } = env;

  try {
    await expect(page.getByText("Not published", { exact: true })).toBeVisible();

    // Build Webhook -> Set with tier = "v1"
    await page.getByRole("button", { name: "Webhook trigger", exact: true }).click();
    await expect(page.locator(".react-flow__node")).toHaveCount(1);

    const settings = page.getByRole("complementary", { name: "Step settings" });
    await page.getByRole("button", { name: "Add step" }).click();
    await page
      .getByRole("dialog", { name: "Add step" })
      .getByRole("option", { name: /^Set\b/ })
      .first()
      .click();
    await expect(page.locator(".react-flow__node")).toHaveCount(2);

    await settings.getByRole("button", { name: "+ Add value" }).click();
    await settings.getByLabel("Value 1 key").fill("tier");
    await settings.getByLabel("Value 1 value").fill("v1");
    await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 10_000 });

    // Select Webhook, verify publish hint, create address, call it -> 409
    await nodeByName(page, "Webhook").click();
    await expect(
      settings.getByText("Publish the workflow to make this address work."),
    ).toBeVisible();
    await settings.getByRole("button", { name: "Create web address" }).click();
    const urlInput = settings.getByLabel("Web address");
    await expect(urlInput).toBeVisible({ timeout: 10_000 });
    const hookUrl = await urlInput.inputValue();

    const unpubResp = await request.post(hookUrl, {
      data: { lead: "a" },
      headers: { "Content-Type": "application/json" },
    });
    expect(unpubResp.status()).toBe(409);

    // Publish with message
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Publish workflow" });
    await expect(dialog.getByText("Live web address calls will use this version.")).toBeVisible();
    await dialog.getByLabel("What changed? (optional)").fill("Initial version");
    await dialog.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 10_000 });
    await expect(page.getByText("Version 1 live", { exact: true })).toBeVisible();
    await expect(settings.getByText("Publish the workflow to make this address work.")).toHaveCount(
      0,
    );

    // Call live address -> 202, run succeeds with "Version 1" and tier "v1"
    const live1 = await request.post(hookUrl, {
      data: { lead: "b" },
      headers: { "Content-Type": "application/json" },
    });
    expect(live1.status()).toBe(202);
    const live1Body = (await live1.json()) as { runId: string };

    await page.getByRole("button", { name: /Runs/ }).click();
    const menu = page.getByRole("menu", { name: "Recent runs" });
    await expect(menu.getByText("Version 1")).toBeVisible({ timeout: 10_000 });
    await menu.getByRole("menuitem").first().click();
    const resultsPanel = page.getByRole("complementary", { name: "Run results" });
    await expect(resultsPanel.getByText("Succeeded", { exact: true }).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(resultsPanel.getByText("Version 1")).toBeVisible();
    await resultsPanel.getByRole("option", { name: /Set/ }).click();
    await expect(resultsPanel.getByText('"v1"')).toBeVisible();

    // Close run view, edit Set to "v2" WITHOUT publishing
    await page.getByRole("button", { name: "Close run" }).click();
    await nodeByName(page, "Set").click();
    await settings.getByLabel("Value 1 value").fill("v2");
    await expect(
      page.getByText("Version 1 live · Unpublished changes", { exact: true }),
    ).toBeVisible();

    // Real call still returns "v1"
    const liveStillV1 = await request.post(hookUrl, {
      data: { lead: "c" },
      headers: { "Content-Type": "application/json" },
    });
    expect(liveStillV1.status()).toBe(202);
    const liveStillV1Body = (await liveStillV1.json()) as { runId: string };
    expect(liveStillV1Body.runId).not.toBe(live1Body.runId);

    await expect(async () => {
      const runRes = await request.get(
        `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/runs/${liveStillV1Body.runId}`,
        { headers: { Authorization: `Bearer ${env.accessToken}` } },
      );
      const detail = (await runRes.json()) as {
        status: string;
        versionNumber: number | null;
        nodes: Array<{ type: string; output: Record<string, unknown> | null }>;
      };
      expect(detail.status).toBe("succeeded");
      expect(detail.versionNumber).toBe(1);
      const setExec = detail.nodes.find((n) => n.type === "set");
      expect(setExec?.output?.tier).toBe("v1");
    }).toPass({ timeout: 10_000 });

    // Publish Version 2 -> next call returns "v2" and shows Version 2
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const dialog2 = page.getByRole("dialog", { name: "Publish workflow" });
    await dialog2.getByLabel("What changed? (optional)").fill("Switch to v2");
    await dialog2.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(dialog2).toBeHidden({ timeout: 10_000 });
    await expect(page.getByText("Version 2 live", { exact: true })).toBeVisible();

    const live2 = await request.post(hookUrl, {
      data: { lead: "d" },
      headers: { "Content-Type": "application/json" },
    });
    expect(live2.status()).toBe(202);
    const live2Body = (await live2.json()) as { runId: string };

    await expect(async () => {
      const runRes = await request.get(
        `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/runs/${live2Body.runId}`,
        { headers: { Authorization: `Bearer ${env.accessToken}` } },
      );
      const detail = (await runRes.json()) as {
        status: string;
        versionNumber: number | null;
        nodes: Array<{ type: string; output: Record<string, unknown> | null }>;
      };
      expect(detail.status).toBe("succeeded");
      expect(detail.versionNumber).toBe(2);
      const setExec = detail.nodes.find((n) => n.type === "set");
      expect(setExec?.output?.tier).toBe("v2");
    }).toPass({ timeout: 10_000 });

    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 publish (c, d, e): undo clears unpublished state, broken draft blocks Publish while live still runs, immediate publish saves pending edit", async ({
  browser,
  request,
}) => {
  const graph = {
    nodes: [
      {
        id: "pub_hook_1",
        type: "webhookTrigger",
        name: "Hook",
        parameters: {},
        position: { x: 40, y: 120 },
      },
      {
        id: "pub_set_1",
        type: "set",
        name: "Tag",
        parameters: { values: { label: "initial" }, keepInput: true },
        position: { x: 340, y: 120 },
      },
    ],
    edges: [{ source: "pub_hook_1", sourceOutput: "main", target: "pub_set_1" }],
  };

  const env = await setupSignedInWorkspace(browser, request, "pub-undo", "Undo Flow", graph);
  const { page, errors } = env;

  try {
    // Create webhook & publish v1 via API so test starts fast
    const hookRes = await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/webhooks`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { nodeId: "pub_hook_1" },
      },
    );
    expect(hookRes.status()).toBe(201);
    const { url: relHookUrl } = (await hookRes.json()) as { url: string };
    const hookUrl = `${API_URL}${relHookUrl}`;

    const wfRes = await request.get(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
      { headers: { Authorization: `Bearer ${env.accessToken}` } },
    );
    const wfJson = (await wfRes.json()) as { revision: number };
    const pubRes = await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/publish`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { revision: wfJson.revision, message: "v1" },
      },
    );
    expect(pubRes.status()).toBe(201);

    await page.reload();
    await expect(page.getByText("Version 1 live", { exact: true })).toBeVisible();
    const publishBtn = page.getByRole("button", { name: "Publish", exact: true });
    await expect(publishBtn).toBeDisabled();
    await expect(publishBtn).toHaveAttribute("aria-description", "No changes to publish");

    // (c) Edit and undo -> badge returns to Version 1 live, Publish disabled
    await nodeByName(page, "Tag").click();
    const settings = page.getByRole("complementary", { name: "Step settings" });
    const valInput = settings.getByLabel("Value 1 value");
    await valInput.fill("changed");
    await expect(
      page.getByText("Version 1 live · Unpublished changes", { exact: true }),
    ).toBeVisible();
    await expect(publishBtn).toBeEnabled();

    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByText("Version 1 live", { exact: true })).toBeVisible();
    await expect(publishBtn).toBeDisabled();
    await expect(publishBtn).toHaveAttribute("aria-description", "No changes to publish");

    // (d) Break the draft -> Publish disabled with reason, live webhook still runs v1
    await valInput.fill("{{ 1 + }}");
    await expect(publishBtn).toBeDisabled({ timeout: 5_000 });
    await expect(publishBtn).toHaveAttribute("aria-description", /Fix 1 problem first/);

    const liveWhileBroken = await request.post(hookUrl, {
      data: { ok: true },
      headers: { "Content-Type": "application/json" },
    });
    expect(liveWhileBroken.status()).toBe(202);

    // (e) Type a valid edit and click Publish immediately (without waiting for autosave debounce)
    await valInput.fill("instant-v2");
    await expect(publishBtn).toBeEnabled({ timeout: 5_000 });
    await publishBtn.click();
    const dialog = page.getByRole("dialog", { name: "Publish workflow" });
    await dialog.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 10_000 });
    await expect(page.getByText("Version 2 live", { exact: true })).toBeVisible();

    const liveAfterInstant = await request.post(hookUrl, {
      data: { ok: true },
      headers: { "Content-Type": "application/json" },
    });
    expect(liveAfterInstant.status()).toBe(202);
    const { runId } = (await liveAfterInstant.json()) as { runId: string };

    await expect(async () => {
      const r = await request.get(
        `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/runs/${runId}`,
        { headers: { Authorization: `Bearer ${env.accessToken}` } },
      );
      const detail = (await r.json()) as {
        status: string;
        nodes: Array<{ type: string; output: Record<string, unknown> | null }>;
      };
      expect(detail.status).toBe("succeeded");
      expect(detail.nodes.find((n) => n.type === "set")?.output?.label).toBe("instant-v2");
    }).toPass({ timeout: 10_000 });

    await assertNoStepIdsOnScreen(page, ["pub_hook_1", "pub_set_1"]);
    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 publish (f): viewer sees publish badge but no Publish button", async ({
  browser,
  request,
}) => {
  const graph = {
    nodes: [
      {
        id: "vw_trig_1",
        type: "manualTrigger",
        name: "Start",
        parameters: {},
        position: { x: 40, y: 120 },
      },
    ],
    edges: [],
  };
  const env = await setupSignedInWorkspace(browser, request, "pub-viewer", "Viewer Flow", graph);
  const viewerEmail = `pub-viewer-u-${Date.now()}@example.com`;

  const viewerCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const viewerPage = await viewerCtx.newPage();
  const viewerErrors: string[] = [];
  collectErrors(viewerPage, viewerErrors);

  try {
    // Publish v1
    const wfRes = await request.get(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
      { headers: { Authorization: `Bearer ${env.accessToken}` } },
    );
    const wfJson = (await wfRes.json()) as { revision: number };
    await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/publish`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { revision: wfJson.revision, message: "live" },
      },
    );

    // Invite viewer
    const invRes = await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/invitations`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { email: viewerEmail, role: "viewer" },
      },
    );
    expect(invRes.status()).toBe(201);
    const { token } = (await invRes.json()) as { token: string };

    // Viewer signs up & accepts via API, then logs in through the UI
    const signUpRes = await request.post(`${API_URL}/api/v1/auth/signup`, {
      data: { displayName: "Viewer Person", email: viewerEmail, password: TEST_PASSWORD },
    });
    expect(signUpRes.status()).toBe(201);
    const viewerLoginRes = await request.post(`${API_URL}/api/v1/auth/login`, {
      data: { email: viewerEmail, password: TEST_PASSWORD },
    });
    const { accessToken: viewerToken } = (await viewerLoginRes.json()) as { accessToken: string };
    const acceptRes = await request.post(`${API_URL}/api/v1/invitations/accept`, {
      headers: { Authorization: `Bearer ${viewerToken}` },
      data: { token },
    });
    expect(acceptRes.status()).toBe(200);

    await viewerPage.goto("/login");
    await viewerPage.getByLabel("Email").fill(viewerEmail);
    await viewerPage.getByLabel("Password").fill(TEST_PASSWORD);
    await viewerPage.getByRole("button", { name: "Sign in" }).click();
    await expect(viewerPage).toHaveURL(new RegExp(`/w/${env.slug}$`));

    // Workflows page shows Version 1 live
    await expect(viewerPage.getByText("Version 1 live")).toBeVisible();

    // Open canvas -> badge visible, Publish button absent
    await viewerPage.goto(env.workflowUrl);
    await expect(viewerPage.getByText("Version 1 live", { exact: true })).toBeVisible();
    await expect(viewerPage.getByRole("button", { name: "Publish" })).toHaveCount(0);

    await assertNoStepIdsOnScreen(viewerPage, ["vw_trig_1"]);
    expect(viewerErrors).toEqual([]);
  } finally {
    await viewerCtx.close();
    await env.close();
  }
});

test("Phase 5 publish (g): at 1024x768 top bar has no overlap and Publish dialog corners are visible", async ({
  browser,
  request,
}) => {
  const graph = {
    nodes: [
      {
        id: "lay_hook_1",
        type: "webhookTrigger",
        name: "Hook",
        parameters: {},
        position: { x: 40, y: 120 },
      },
      {
        id: "lay_set_1",
        type: "set",
        name: "Tag",
        parameters: { values: { k: "v" }, keepInput: true },
        position: { x: 340, y: 120 },
      },
    ],
    edges: [{ source: "lay_hook_1", sourceOutput: "main", target: "lay_set_1" }],
  };

  const env = await setupSignedInWorkspace(
    browser,
    request,
    "pub-layout",
    "Very Long Workflow Name For Compact 1024x768 Top Bar Verification",
    graph,
    { width: 1024, height: 768 },
  );
  const { page, errors } = env;

  try {
    await expect(page.getByText("Not published", { exact: true })).toBeVisible();

    // Check top bar buttons fit inside viewport and do not overlap
    const topBarCheck = await page.evaluate(() => {
      const vw = window.innerWidth;
      const publishBtn = Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Publish",
      );
      const runBtn = Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Run",
      );
      const pRect = publishBtn?.getBoundingClientRect();
      const rRect = runBtn?.getBoundingClientRect();
      return {
        vw,
        scrollWidth: document.documentElement.scrollWidth,
        pRect: pRect
          ? { left: pRect.left, right: pRect.right, top: pRect.top, bottom: pRect.bottom }
          : null,
        rRect: rRect
          ? { left: rRect.left, right: rRect.right, top: rRect.top, bottom: rRect.bottom }
          : null,
      };
    });
    expect(topBarCheck.pRect).not.toBeNull();
    expect(topBarCheck.rRect).not.toBeNull();
    expect(topBarCheck.pRect!.right).toBeLessThanOrEqual(topBarCheck.rRect!.left);
    expect(topBarCheck.rRect!.right).toBeLessThanOrEqual(topBarCheck.vw);
    expect(topBarCheck.scrollWidth).toBeLessThanOrEqual(topBarCheck.vw);

    // Open Publish dialog, enter >500 chars to trigger an error, verify all 4 corners via elementFromPoint
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Publish workflow" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("What changed? (optional)").fill("Long line ".repeat(60));
    await dialog.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();

    const check = await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"][aria-modal="true"]') as HTMLElement;
      const rect = dlg.getBoundingClientRect();
      const inset = 4;
      const points = [
        { name: "top-left", x: rect.left + inset, y: rect.top + inset },
        { name: "top-right", x: rect.right - inset, y: rect.top + inset },
        { name: "bottom-left", x: rect.left + inset, y: rect.bottom - inset },
        { name: "bottom-right", x: rect.right - inset, y: rect.bottom - inset },
      ];
      return {
        rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        scrollWidth: document.documentElement.scrollWidth,
        results: points.map((pt) => {
          const hit = document.elementFromPoint(pt.x, pt.y);
          return { name: pt.name, inside: Boolean(hit && dlg.contains(hit)) };
        }),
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

    await assertNoStepIdsOnScreen(page, ["lay_hook_1", "lay_set_1"]);
    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 publish (Fix 1a): Tab and Shift+Tab stay inside Publish dialog and Escape restores focus to Publish button", async ({
  browser,
  request,
}) => {
  const graph = {
    nodes: [
      {
        id: "trap_trig_1",
        type: "manualTrigger",
        name: "Start",
        parameters: {},
        position: { x: 40, y: 120 },
      },
    ],
    edges: [],
  };

  const env = await setupSignedInWorkspace(browser, request, "pub-trap", "Focus Trap Flow", graph);
  const { page, errors } = env;

  try {
    const publishBtn = page.getByRole("button", { name: "Publish", exact: true });
    await publishBtn.focus();
    await publishBtn.click();
    const dialog = page.getByRole("dialog", { name: "Publish workflow" });
    await expect(dialog).toBeVisible();

    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"][aria-modal="true"]');
        return Boolean(dlg && document.activeElement && dlg.contains(document.activeElement));
      });
      expect(inside, `Tab #${i + 1} must stay inside Publish dialog`).toBe(true);
    }

    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("Shift+Tab");
      const inside = await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"][aria-modal="true"]');
        return Boolean(dlg && document.activeElement && dlg.contains(document.activeElement));
      });
      expect(inside, `Shift+Tab #${i + 1} must stay inside Publish dialog`).toBe(true);
    }

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(publishBtn).toBeFocused();

    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 publish (Fix 1b): at 1024x768 widest top bar fits name, badge, Reload/Retry, and all buttons without overlap", async ({
  browser,
  request,
}) => {
  const initialGraph = {
    nodes: [
      {
        id: "wide_trig_1",
        type: "manualTrigger",
        name: "Start",
        parameters: {},
        position: { x: 40, y: 120 },
      },
      {
        id: "wide_set_1",
        type: "set",
        name: "First Step",
        parameters: { values: { a: "ok" }, keepInput: true },
        position: { x: 300, y: 120 },
      },
      {
        id: "wide_set_2",
        type: "set",
        name: "Second Step",
        parameters: { values: { b: "ok" }, keepInput: true },
        position: { x: 560, y: 120 },
      },
    ],
    edges: [
      { source: "wide_trig_1", sourceOutput: "main", target: "wide_set_1" },
      { source: "wide_set_1", sourceOutput: "main", target: "wide_set_2" },
    ],
  };

  const longName = "Very Long Customer Onboarding And Lead Routing Automation Workflow";
  const env = await setupSignedInWorkspace(browser, request, "pub-wide", longName, initialGraph, {
    width: 1024,
    height: 768,
  });
  const { page, errors } = env;

  const verifyTopBarElements = async (actionButtonText: string) => {
    const check = await page.evaluate((actionText) => {
      const vw = window.innerWidth;
      const heading = document.querySelector("h1") as HTMLElement | null;
      const badge = document.querySelector('[title*="Version 1 live"]') as HTMLElement | null;
      const buttons = Array.from(document.querySelectorAll("button"));
      const findBtn = (label: string) =>
        buttons.find(
          (b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label,
        ) ?? null;

      const items: Array<{ name: string; el: HTMLElement | null }> = [
        { name: "workflowName", el: heading },
        { name: "publishBadge", el: badge },
        { name: actionText, el: findBtn(actionText) },
        { name: "Undo", el: findBtn("Undo") },
        { name: "Redo", el: findBtn("Redo") },
        { name: "Runs", el: buttons.find((b) => b.textContent?.includes("Runs")) ?? null },
        {
          name: "problems",
          el: buttons.find((b) => /\d+\s+problems?/.test(b.textContent ?? "")) ?? null,
        },
        { name: "Publish", el: findBtn("Publish") },
        { name: "Run", el: findBtn("Run") },
      ];

      const measured = items.map(({ name, el }) => {
        if (!el) {
          return {
            name,
            found: false,
            width: 0,
            left: 0,
            right: 0,
            leftHit: false,
            rightHit: false,
          };
        }
        const rect = el.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        const leftEl = document.elementFromPoint(rect.left + 4, midY);
        const rightEl = document.elementFromPoint(rect.right - 4, midY);
        const hits = (hit: Element | null) =>
          Boolean(hit && (hit === el || el.contains(hit) || hit.contains(el)));
        return {
          name,
          found: true,
          width: rect.width,
          left: rect.left,
          right: rect.right,
          leftHit: hits(leftEl),
          rightHit: hits(rightEl),
        };
      });

      return {
        vw,
        scrollWidth: document.documentElement.scrollWidth,
        badgeTitle: badge?.getAttribute("title") ?? null,
        measured,
      };
    }, actionButtonText);

    expect(check.scrollWidth).toBeLessThanOrEqual(check.vw);
    expect(check.badgeTitle).toBe("Version 1 live · Unpublished changes");
    for (const item of check.measured) {
      expect(item.found, `${item.name} must exist in top bar`).toBe(true);
      expect(item.left, `${item.name} left >= 0`).toBeGreaterThanOrEqual(0);
      expect(item.right, `${item.name} right <= viewport`).toBeLessThanOrEqual(check.vw);
      expect(item.leftHit, `${item.name} left end must be visible via elementFromPoint`).toBe(true);
      expect(item.rightHit, `${item.name} right end must be visible via elementFromPoint`).toBe(
        true,
      );
    }
    const nameItem = check.measured.find((m) => m.name === "workflowName")!;
    expect(nameItem.width).toBeGreaterThanOrEqual(80);
    // Verify no horizontal overlap between consecutive top bar items
    for (let i = 1; i < check.measured.length; i++) {
      expect(
        check.measured[i]!.left,
        `${check.measured[i - 1]!.name} must not overlap ${check.measured[i]!.name}`,
      ).toBeGreaterThanOrEqual(check.measured[i - 1]!.right - 1);
    }
  };

  try {
    // Publish v1 via API, then introduce 2 problems in draft via API and load page
    const wf1 = (await (
      await request.get(
        `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
        { headers: { Authorization: `Bearer ${env.accessToken}` } },
      )
    ).json()) as { revision: number };

    const pubRes = await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/publish`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { revision: wf1.revision, message: "v1" },
      },
    );
    expect(pubRes.status()).toBe(201);

    const brokenGraph = {
      ...initialGraph,
      nodes: initialGraph.nodes.map((n) =>
        n.type === "set"
          ? { ...n, parameters: { values: { a: "{{ 1 + }}" }, keepInput: true } }
          : n,
      ),
    };
    const putBroken = await request.put(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { name: longName, revision: wf1.revision, graph: brokenGraph },
      },
    );
    expect(putBroken.status()).toBe(200);
    const wfAfterBroken = (await putBroken.json()) as { revision: number };

    await page.reload();
    await expect(page.getByRole("button", { name: "2 problems" })).toBeVisible({ timeout: 10_000 });

    // 1. Trigger a real save conflict by advancing revision via API, then editing in UI
    const bumpRes = await request.put(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { name: longName, revision: wfAfterBroken.revision, graph: brokenGraph },
      },
    );
    expect(bumpRes.status()).toBe(200);

    await nodeByName(page, "First Step").click();
    const settings = page.getByRole("complementary", { name: "Step settings" });
    await settings.getByLabel("Value 1 value").fill("{{ 2 + }}");
    await expect(page.getByRole("button", { name: "Edited elsewhere – Reload" })).toBeVisible({
      timeout: 10_000,
    });
    await verifyTopBarElements("Edited elsewhere – Reload");

    // 2. Reload cleanly, then simulate a save failure to verify "Couldn't save – Retry"
    await page.reload();
    await expect(page.getByRole("button", { name: "2 problems" })).toBeVisible({ timeout: 10_000 });
    await page.route(`**/w/${env.slug}/workflows/${env.workflowId}`, async (route) => {
      if (route.request().method() === "POST") {
        await route.abort("failed");
      } else {
        await route.continue();
      }
    });
    await nodeByName(page, "First Step").click();
    await settings.getByLabel("Value 1 value").fill("{{ 3 + }}");
    await expect(page.getByRole("button", { name: "Couldn't save – Retry" })).toBeVisible({
      timeout: 10_000,
    });
    await verifyTopBarElements("Couldn't save – Retry");

    expect(
      errors.filter((e) => !e.includes("Failed to fetch") && !e.includes("net::ERR_FAILED")),
    ).toEqual([]);
  } finally {
    await env.close();
  }
});
