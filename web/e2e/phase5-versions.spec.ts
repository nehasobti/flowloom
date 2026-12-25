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

function webhookSetGraph(tagValue: string) {
  return {
    nodes: [
      {
        id: "ver_hook_1",
        type: "webhookTrigger",
        name: "Hook",
        parameters: {},
        position: { x: 40, y: 120 },
      },
      {
        id: "ver_set_1",
        type: "set",
        name: "Tag",
        parameters: { values: { tier: tagValue }, keepInput: true },
        position: { x: 340, y: 120 },
      },
    ],
    edges: [{ source: "ver_hook_1", sourceOutput: "main", target: "ver_set_1" }],
  };
}

async function setupWorkflow(
  browser: Browser,
  request: APIRequestContext,
  prefix: string,
  workflowName: string,
  graph: unknown,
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
  await page.getByLabel("Display name").fill("Version Owner");
  await page.getByLabel("Email").fill(ownerEmail);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();

  await page.getByLabel("Workspace name").fill(`Ver ${unique}`);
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

  const putRes = await request.put(
    `${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: { name: workflowName, revision: createdWf.revision, graph },
    },
  );
  expect(putRes.status()).toBe(200);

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

test("Phase 5 versions (a, b): list shows newest first with Live mark; opened version is strictly read-only, survives reload, and Back to draft keeps Undo", async ({
  browser,
  request,
}) => {
  const env = await setupWorkflow(
    browser,
    request,
    "ver-ro",
    "Version Read Only",
    webhookSetGraph("alpha"),
  );
  const { page, errors } = env;

  try {
    // Publish version 1
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    let pubDialog = page.getByRole("dialog", { name: "Publish workflow" });
    await pubDialog.getByLabel("What changed? (optional)").fill("Initial alpha");
    await pubDialog.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(pubDialog).toBeHidden({ timeout: 10_000 });
    await expect(page.getByText("Version 1 live")).toBeVisible();

    // Edit to "beta" and publish version 2
    await nodeByName(page, "Tag").click();
    const settings = page.getByRole("complementary", { name: "Step settings" });
    await settings.getByLabel("Value 1 value").fill("beta");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    pubDialog = page.getByRole("dialog", { name: "Publish workflow" });
    await pubDialog.getByLabel("What changed? (optional)").fill("Switch to beta");
    await pubDialog.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(pubDialog).toBeHidden({ timeout: 10_000 });
    await expect(page.getByText("Version 2 live")).toBeVisible();

    // Make one more draft edit ("gamma") so we can verify Undo works after Back to draft
    await settings.getByLabel("Value 1 value").fill("gamma");
    await settings.getByRole("button", { name: "Close step settings" }).click();

    // (a) Open Versions list -> newest first, author, messages, Live on version 2
    await page.getByRole("button", { name: /Version 2 live/ }).click();
    const listDialog = page.getByRole("dialog", { name: "Versions" });
    await expect(listDialog).toBeVisible();
    const rows = listDialog.locator("button");
    await expect(rows.nth(0)).toContainText("Version 2");
    await expect(rows.nth(0)).toContainText("Live");
    await expect(rows.nth(0)).toContainText("Version Owner");
    await expect(rows.nth(0)).toContainText("Switch to beta");
    await expect(rows.nth(1)).toContainText("Version 1");
    await expect(rows.nth(1)).toContainText("Initial alpha");

    // (b) Open Version 1 -> saves pending edit first, opens read-only at ?version=1
    await rows.nth(1).click();
    await expect(page).toHaveURL(/\?version=1$/);
    const banner = page.getByRole("region", { name: "Viewing saved version" });
    await expect(banner).toContainText("Version 1 · by Version Owner");
    await expect(banner).toContainText("Initial alpha");
    const bannerTimeTitle = await banner.locator("time").getAttribute("title");
    expect(bannerTimeTitle).toBeTruthy();
    expect(bannerTimeTitle!).not.toMatch(/T\d{2}:\d{2}:\d{2}\.\d+Z$/);

    // Really drag Tag with the mouse -> relative position to Hook must not change
    const hookBefore = await nodeByName(page, "Hook").boundingBox();
    const tagBefore = await nodeByName(page, "Tag").boundingBox();
    expect(hookBefore).not.toBeNull();
    expect(tagBefore).not.toBeNull();
    await page.mouse.move(
      tagBefore!.x + tagBefore!.width / 2,
      tagBefore!.y + tagBefore!.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      tagBefore!.x + tagBefore!.width / 2 + 120,
      tagBefore!.y + tagBefore!.height / 2 + 60,
      { steps: 8 },
    );
    await page.mouse.up();
    const hookAfter = await nodeByName(page, "Hook").boundingBox();
    const tagAfter = await nodeByName(page, "Tag").boundingBox();
    expect(Math.abs(tagAfter!.x - hookAfter!.x - (tagBefore!.x - hookBefore!.x))).toBeLessThan(2);
    expect(Math.abs(tagAfter!.y - hookAfter!.y - (tagBefore!.y - hookBefore!.y))).toBeLessThan(2);

    // Capture server draft revision right after opening Version 1
    const revBefore = (
      (await (
        await request.get(
          `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
          { headers: { Authorization: `Bearer ${env.accessToken}` } },
        )
      ).json()) as { revision: number }
    ).revision;

    // Click Tag -> settings show old value "alpha" and are read-only
    await nodeByName(page, "Tag").click();
    await expect(settings.getByLabel("Value 1 value")).toHaveValue("alpha");
    await expect(settings.getByLabel("Value 1 value")).toBeDisabled();
    await settings.getByRole("button", { name: "Close step settings" }).click();

    // Try Delete, Ctrl+Z, Ctrl+D -> nothing changes and server revision stays identical
    await nodeByName(page, "Tag").click();
    await page.keyboard.press("Delete");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+d");
    await expect(page.locator(".react-flow__node")).toHaveCount(2);

    const revAfter = (
      (await (
        await request.get(
          `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
          { headers: { Authorization: `Bearer ${env.accessToken}` } },
        )
      ).json()) as { revision: number }
    ).revision;
    expect(revAfter).toBe(revBefore);

    // Reload -> still Version 1
    await page.reload();
    await expect(page).toHaveURL(/\?version=1$/);
    await expect(page.getByRole("region", { name: "Viewing saved version" })).toContainText(
      "Version 1",
    );

    // Back to draft -> shows draft ("gamma") and draft is editable again
    await page.getByRole("button", { name: "Back to draft" }).click();
    await expect(page).not.toHaveURL(/\?version=/);
    await nodeByName(page, "Tag").click();
    await expect(settings.getByLabel("Value 1 value")).toHaveValue("gamma");

    // Also verify Undo works when returning from Version 1 without reload
    await settings.getByLabel("Value 1 value").fill("delta");
    await page.getByRole("button", { name: /Version 2 live/ }).click();
    await page
      .getByRole("dialog", { name: "Versions" })
      .getByRole("button", { name: /Version 1/ })
      .click();
    await expect(page).toHaveURL(/\?version=1$/);
    await page.getByRole("button", { name: "Back to draft" }).click();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await nodeByName(page, "Tag").click();
    await expect(settings.getByLabel("Value 1 value")).toHaveValue("gamma");

    await assertNoStepIdsOnScreen(page, ["ver_hook_1", "ver_set_1"]);
    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 versions (c): restore version 1 leaves live webhook on version 2, Undo reverts restore, restore + publish makes version 3 live", async ({
  browser,
  request,
}) => {
  const env = await setupWorkflow(
    browser,
    request,
    "ver-restore",
    "Version Restore Flow",
    webhookSetGraph("old-v1"),
  );
  const { page, errors } = env;

  try {
    // Create webhook + publish v1 ("old-v1") + save & publish v2 ("live-v2") via API
    const hookRes = await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/webhooks`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { nodeId: "ver_hook_1" },
      },
    );
    expect(hookRes.status()).toBe(201);
    const { url: relHookUrl } = (await hookRes.json()) as { url: string };
    const hookUrl = `${API_URL}${relHookUrl}`;

    let wfJson = (await (
      await request.get(
        `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
        { headers: { Authorization: `Bearer ${env.accessToken}` } },
      )
    ).json()) as { revision: number };

    await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/publish`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { revision: wfJson.revision, message: "v1" },
      },
    );

    const put2 = await request.put(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: {
          name: "Version Restore Flow",
          revision: wfJson.revision,
          graph: webhookSetGraph("live-v2"),
        },
      },
    );
    wfJson = (await put2.json()) as { revision: number };
    await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/publish`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { revision: wfJson.revision, message: "v2" },
      },
    );

    await page.reload();
    await expect(page.getByText("Version 2 live")).toBeVisible();

    // Open Version 1 and restore it
    await page.getByRole("button", { name: /Version 2 live/ }).click();
    await page
      .getByRole("dialog", { name: "Versions" })
      .getByRole("button", { name: /Version 1/ })
      .click();
    await expect(page).toHaveURL(/\?version=1$/);

    await page.getByRole("button", { name: "Restore this version" }).click();
    const confirmDialog = page.getByRole("dialog", { name: "Restore version 1?" });
    await expect(confirmDialog).toBeVisible();
    await expect(confirmDialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    // Double-click Restore -> restores once (one undo step)
    await confirmDialog.getByRole("button", { name: "Restore", exact: true }).dblclick();
    await expect(confirmDialog).toBeHidden();
    await expect(page).not.toHaveURL(/\?version=/);
    await expect(page.getByText("Version 1 restored to your draft")).toBeVisible();

    // Draft now has "old-v1"
    const settings = page.getByRole("complementary", { name: "Step settings" });
    await nodeByName(page, "Tag").click();
    await expect(settings.getByLabel("Value 1 value")).toHaveValue("old-v1");

    // Real webhook call STILL runs Version 2 ("live-v2")
    const callWhileRestored = await request.post(hookUrl, {
      data: { check: 1 },
      headers: { "Content-Type": "application/json" },
    });
    expect(callWhileRestored.status()).toBe(202);
    const { runId: runIdV2 } = (await callWhileRestored.json()) as { runId: string };
    await expect(async () => {
      const r = await request.get(
        `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/runs/${runIdV2}`,
        { headers: { Authorization: `Bearer ${env.accessToken}` } },
      );
      const detail = (await r.json()) as {
        status: string;
        versionNumber: number | null;
        nodes: Array<{ type: string; output: Record<string, unknown> | null }>;
      };
      expect(detail.status).toBe("succeeded");
      expect(detail.versionNumber).toBe(2);
      expect(detail.nodes.find((n) => n.type === "set")?.output?.tier).toBe("live-v2");
    }).toPass({ timeout: 10_000 });

    // Undo brings back "live-v2"
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(settings.getByLabel("Value 1 value")).toHaveValue("live-v2");

    // Redo restores "old-v1" again, then Publish -> Version 3 is live with "old-v1"
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(settings.getByLabel("Value 1 value")).toHaveValue("old-v1");

    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const pubDialog = page.getByRole("dialog", { name: "Publish workflow" });
    await pubDialog.getByLabel("What changed? (optional)").fill("Roll back to v1");
    await pubDialog.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(pubDialog).toBeHidden({ timeout: 10_000 });
    await expect(page.getByText("Version 3 live")).toBeVisible();

    const callAfterV3 = await request.post(hookUrl, {
      data: { check: 2 },
      headers: { "Content-Type": "application/json" },
    });
    expect(callAfterV3.status()).toBe(202);
    const { runId: runIdV3 } = (await callAfterV3.json()) as { runId: string };
    await expect(async () => {
      const r = await request.get(
        `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/runs/${runIdV3}`,
        { headers: { Authorization: `Bearer ${env.accessToken}` } },
      );
      const detail = (await r.json()) as {
        status: string;
        versionNumber: number | null;
        nodes: Array<{ type: string; output: Record<string, unknown> | null }>;
      };
      expect(detail.status).toBe("succeeded");
      expect(detail.versionNumber).toBe(3);
      expect(detail.nodes.find((n) => n.type === "set")?.output?.tier).toBe("old-v1");
    }).toPass({ timeout: 10_000 });

    await assertNoStepIdsOnScreen(page, ["ver_hook_1", "ver_set_1"]);
    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 versions (d, e): ?version=999 opens draft with notice, opening a run removes ?version, and viewer sees versions without Restore", async ({
  browser,
  request,
}) => {
  const env = await setupWorkflow(
    browser,
    request,
    "ver-url",
    "Version URL & Viewer",
    webhookSetGraph("v1-data"),
  );
  const { page, errors } = env;

  const viewerEmail = `ver-viewer-${Date.now()}@example.com`;
  const viewerCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const viewerPage = await viewerCtx.newPage();
  const viewerErrors: string[] = [];
  collectErrors(viewerPage, viewerErrors);

  try {
    const wfJson = (await (
      await request.get(
        `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
        { headers: { Authorization: `Bearer ${env.accessToken}` } },
      )
    ).json()) as { revision: number };
    await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/publish`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { revision: wfJson.revision, message: "First version" },
      },
    );

    // Start a draft run so Runs dropdown has an entry
    await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/runs`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { payload: { hello: "world" } },
      },
    );

    // (d) ?version=999 opens draft with a notice and strips ?version
    await page.goto(`${env.workflowUrl}?version=999`);
    await expect(page.getByText("Version not found. Showing the current draft.")).toBeVisible();
    await expect(page).not.toHaveURL(/\?version=/);

    // Open ?version=1, then open a run -> ?version is removed and ?run is set
    await page.goto(`${env.workflowUrl}?version=1`);
    await expect(page.getByRole("region", { name: "Viewing saved version" })).toBeVisible();
    await page.getByRole("button", { name: /Runs/ }).click();
    await page.getByRole("menu", { name: "Recent runs" }).getByRole("menuitem").first().click();
    await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
    await expect(page).not.toHaveURL(/version=/);

    // (e) Viewer can open Versions list and Version 1, sees no Restore button
    const invRes = await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/invitations`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { email: viewerEmail, role: "viewer" },
      },
    );
    const { token } = (await invRes.json()) as { token: string };
    await request.post(`${API_URL}/api/v1/auth/signup`, {
      data: { displayName: "Viewer User", email: viewerEmail, password: TEST_PASSWORD },
    });
    const vLogin = await request.post(`${API_URL}/api/v1/auth/login`, {
      data: { email: viewerEmail, password: TEST_PASSWORD },
    });
    const { accessToken: viewerToken } = (await vLogin.json()) as { accessToken: string };
    await request.post(`${API_URL}/api/v1/invitations/accept`, {
      headers: { Authorization: `Bearer ${viewerToken}` },
      data: { token },
    });

    await viewerPage.goto("/login");
    await viewerPage.getByLabel("Email").fill(viewerEmail);
    await viewerPage.getByLabel("Password").fill(TEST_PASSWORD);
    await viewerPage.getByRole("button", { name: "Sign in" }).click();
    await expect(viewerPage).toHaveURL(new RegExp(`/w/${env.slug}$`));

    await viewerPage.goto(env.workflowUrl);
    await viewerPage.getByRole("button", { name: /Version 1 live/ }).click();
    await viewerPage
      .getByRole("dialog", { name: "Versions" })
      .getByRole("button", { name: /Version 1/ })
      .click();
    await expect(viewerPage).toHaveURL(/\?version=1$/);
    await expect(viewerPage.getByRole("region", { name: "Viewing saved version" })).toBeVisible();
    await expect(viewerPage.getByRole("button", { name: "Restore this version" })).toHaveCount(0);

    await assertNoStepIdsOnScreen(viewerPage, ["ver_hook_1", "ver_set_1"]);
    expect(errors).toEqual([]);
    expect(viewerErrors).toEqual([]);
  } finally {
    await viewerCtx.close();
    await env.close();
  }
});

test("Phase 5 versions (f, g): at 1024x768 with long name and 500-char message, list, version bar, and confirm dialog are visible via elementFromPoint", async ({
  browser,
  request,
}) => {
  const longName = "Very Long Customer Onboarding And Lead Routing Automation Workflow";
  const longMsg = `${"Detailed release notes for version 1. ".repeat(12)}End of note.`;

  const env = await setupWorkflow(browser, request, "ver-layout", longName, webhookSetGraph("v1"), {
    width: 1024,
    height: 768,
  });
  const { page, errors } = env;

  const assertElementVisibleAtCorners = async (selector: string, label: string) => {
    const check = await page.evaluate((sel) => {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (!el) {
        return {
          found: false,
          rect: null,
          vw: window.innerWidth,
          vh: window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
          hits: [],
        };
      }
      const rect = el.getBoundingClientRect();
      const inset = 4;
      const pts = [
        { name: "top-left", x: rect.left + inset, y: rect.top + inset },
        { name: "top-right", x: rect.right - inset, y: rect.top + inset },
        { name: "bottom-left", x: rect.left + inset, y: rect.bottom - inset },
        { name: "bottom-right", x: rect.right - inset, y: rect.bottom - inset },
      ];
      return {
        found: true,
        rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
        vw: window.innerWidth,
        vh: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        hits: pts.map((pt) => {
          const hit = document.elementFromPoint(pt.x, pt.y);
          return { name: pt.name, inside: Boolean(hit && (hit === el || el.contains(hit))) };
        }),
      };
    }, selector);

    expect(check.found, `${label} must exist`).toBe(true);
    expect(check.rect!.left, `${label} left >= 0`).toBeGreaterThanOrEqual(0);
    expect(check.rect!.top, `${label} top >= 0`).toBeGreaterThanOrEqual(0);
    expect(check.rect!.right, `${label} right <= vw`).toBeLessThanOrEqual(check.vw);
    expect(check.rect!.bottom, `${label} bottom <= vh`).toBeLessThanOrEqual(check.vh);
    expect(check.scrollWidth, `${label} no horizontal scroll`).toBeLessThanOrEqual(check.vw);
    for (const h of check.hits) {
      expect(h.inside, `${label} ${h.name} should hit element`).toBe(true);
    }
  };

  try {
    const wfJson = (await (
      await request.get(
        `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
        { headers: { Authorization: `Bearer ${env.accessToken}` } },
      )
    ).json()) as { revision: number };
    await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/publish`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { revision: wfJson.revision, message: longMsg },
      },
    );
    // Edit draft so Restore button is enabled
    await request.put(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { name: longName, revision: wfJson.revision, graph: webhookSetGraph("v2-draft") },
      },
    );

    await page.reload();

    // 1. Versions list visible at all 4 corners
    await page.getByRole("button", { name: /Version 1 live/ }).click();
    await expect(page.getByRole("dialog", { name: "Versions" })).toBeVisible();
    await assertElementVisibleAtCorners('[role="dialog"][aria-label="Versions"]', "Versions list");

    // 2. Open Version 1 -> version banner and its buttons visible
    await page
      .getByRole("dialog", { name: "Versions" })
      .getByRole("button", { name: /Version 1/ })
      .click();
    await expect(page.getByRole("region", { name: "Viewing saved version" })).toBeVisible();
    await assertElementVisibleAtCorners(
      '[role="region"][aria-label="Viewing saved version"]',
      "Version banner",
    );

    // 3. Open Restore confirm dialog -> visible at all 4 corners
    await page.getByRole("button", { name: "Restore this version" }).click();
    await expect(page.getByRole("dialog", { name: "Restore version 1?" })).toBeVisible();
    await assertElementVisibleAtCorners(
      '[role="dialog"][aria-modal="true"]',
      "Restore confirm dialog",
    );

    await assertNoStepIdsOnScreen(page, ["ver_hook_1", "ver_set_1"]);
    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 versions (Fix 1a): last click wins when switching versions quickly, and failed save before opening keeps draft and typed text", async ({
  browser,
  request,
}) => {
  const env = await setupWorkflow(
    browser,
    request,
    "ver-race",
    "Version Race & Failed Save",
    webhookSetGraph("v1-val"),
  );
  const { page, errors } = env;

  try {
    // Publish v1 ("v1-val") and v2 ("v2-val") via API
    const wf1 = (await (
      await request.get(
        `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
        { headers: { Authorization: `Bearer ${env.accessToken}` } },
      )
    ).json()) as { revision: number };
    await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/publish`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { revision: wf1.revision, message: "v1" },
      },
    );
    const put2 = await request.put(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: {
          name: "Version Race & Failed Save",
          revision: wf1.revision,
          graph: webhookSetGraph("v2-val"),
        },
      },
    );
    const wf2 = (await put2.json()) as { revision: number };
    await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/publish`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { revision: wf2.revision, message: "v2" },
      },
    );

    await page.reload();
    await expect(page.getByText("Version 2 live")).toBeVisible();

    // 1. Last click wins: delay the first getWorkflowVersion POST (Version 1), then quickly open Version 2
    let delayedOnce = false;
    await page.route(`**/w/${env.slug}/workflows/${env.workflowId}`, async (route) => {
      if (route.request().method() === "POST" && !delayedOnce) {
        const postData = route.request().postData() ?? "";
        if (postData.includes(",1]")) {
          delayedOnce = true;
          await new Promise((r) => setTimeout(r, 900));
        }
      }
      await route.continue();
    });

    await page.getByRole("button", { name: /Version 2 live/ }).click();
    await page
      .getByRole("dialog", { name: "Versions" })
      .getByRole("button", { name: /Version 1/ })
      .click();

    // Immediately open Versions again and click Version 2 before Version 1's delayed response arrives
    await page.getByRole("button", { name: /Version 2 live/ }).click();
    await page
      .getByRole("dialog", { name: "Versions" })
      .getByRole("button", { name: /Version 2/ })
      .click();

    await expect(page).toHaveURL(/\?version=2$/);
    await expect(page.getByRole("region", { name: "Viewing saved version" })).toContainText(
      "Version 2",
    );
    // Wait past the 900ms delay to verify late Version 1 response does NOT overwrite Version 2
    await page.waitForTimeout(1_100);
    await expect(page).toHaveURL(/\?version=2$/);
    await expect(page.getByRole("region", { name: "Viewing saved version" })).toContainText(
      "Version 2",
    );

    await page.unroute(`**/w/${env.slug}/workflows/${env.workflowId}`);
    await page.getByRole("button", { name: "Back to draft" }).click();

    // 2. Failed save before opening a version: draft stays open, typed text kept, notice shown
    await nodeByName(page, "Tag").click();
    const settings = page.getByRole("complementary", { name: "Step settings" });
    await settings.getByLabel("Value 1 value").fill("unsaved-important-text");

    await page.route(`**/w/${env.slug}/workflows/${env.workflowId}`, async (route) => {
      if (route.request().method() === "POST") {
        const postData = route.request().postData() ?? "";
        if (postData.includes("unsaved-important-text")) {
          await route.abort("failed");
          return;
        }
      }
      await route.continue();
    });

    await page.getByRole("button", { name: /Version 2 live/ }).click();
    await page
      .getByRole("dialog", { name: "Versions" })
      .getByRole("button", { name: /Version 1/ })
      .click();

    await expect(
      page.getByText("Couldn't save your latest changes. Retry saving before opening a version."),
    ).toBeVisible({ timeout: 10_000 });
    await expect(page).not.toHaveURL(/\?version=/);
    await expect(page.getByRole("region", { name: "Viewing saved version" })).toHaveCount(0);
    await expect(settings.getByLabel("Value 1 value")).toHaveValue("unsaved-important-text");

    expect(
      errors.filter((e) => !e.includes("Failed to fetch") && !e.includes("net::ERR_FAILED")),
    ).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 versions (Fix 1b): conflict on restore shows Edited elsewhere – Reload and keeps the other person's draft on the server", async ({
  browser,
  request,
}) => {
  const env = await setupWorkflow(
    browser,
    request,
    "ver-conflict",
    "Version Restore Conflict",
    webhookSetGraph("v1-val"),
  );
  const { page, errors } = env;

  try {
    const wf1 = (await (
      await request.get(
        `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
        { headers: { Authorization: `Bearer ${env.accessToken}` } },
      )
    ).json()) as { revision: number };
    await request.post(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}/publish`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: { revision: wf1.revision, message: "v1" },
      },
    );
    const put2 = await request.put(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: {
          name: "Version Restore Conflict",
          revision: wf1.revision,
          graph: webhookSetGraph("draft-v2"),
        },
      },
    );
    const wf2 = (await put2.json()) as { revision: number };

    await page.reload();
    await page.getByRole("button", { name: /Version 1 live/ }).click();
    await page
      .getByRole("dialog", { name: "Versions" })
      .getByRole("button", { name: /Version 1/ })
      .click();
    await expect(page).toHaveURL(/\?version=1$/);

    // Somebody else saves a new draft while Version 1 is open
    const otherSave = await request.put(
      `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
      {
        headers: { Authorization: `Bearer ${env.accessToken}` },
        data: {
          name: "Version Restore Conflict",
          revision: wf2.revision,
          graph: webhookSetGraph("other-person-draft"),
        },
      },
    );
    expect(otherSave.status()).toBe(200);

    // Restore Version 1 -> hits 409 -> "Edited elsewhere – Reload" appears and server keeps other person's draft
    await page.getByRole("button", { name: "Restore this version" }).click();
    await page
      .getByRole("dialog", { name: "Restore version 1?" })
      .getByRole("button", { name: "Restore", exact: true })
      .click();

    await expect(page.getByRole("button", { name: "Edited elsewhere – Reload" })).toBeVisible({
      timeout: 10_000,
    });

    const serverWf = (await (
      await request.get(
        `${API_URL}/api/v1/workspaces/${env.workspaceId}/workflows/${env.workflowId}`,
        { headers: { Authorization: `Bearer ${env.accessToken}` } },
      )
    ).json()) as {
      graph: { nodes: Array<{ id: string; parameters: { values?: { tier?: string } } }> };
    };
    expect(serverWf.graph.nodes.find((n) => n.id === "ver_set_1")?.parameters.values?.tier).toBe(
      "other-person-draft",
    );

    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});
