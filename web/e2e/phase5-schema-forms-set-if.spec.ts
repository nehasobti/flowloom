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

test("Phase 5 schema forms (Set & If): Set types + If greaterThan + run, unclosed {{ is 1 problem, server error in panel, read-only JSON & numeric query preserved, no save on open, viewer disabled", async ({
  browser,
  request,
}) => {
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const ownerEmail = `schema2-owner-${unique}@example.com`;
  const viewerEmail = `schema2-viewer-${unique}@example.com`;
  const slug = `schema2-lab-${unique}`;
  const errors: string[] = [];

  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ownerContext.newPage();
  collectErrors(page, errors);

  try {
    // Sign up and create workspace
    await page.goto("/signup");
    await page.getByLabel("Display name").fill("Schema2 Owner");
    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByLabel("Password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();

    await page.getByLabel("Workspace name").fill(`Schema2 Lab ${unique}`);
    await page.getByLabel("Slug").fill(slug);
    await page.getByRole("button", { name: "Create workspace" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));

    // Create a blank workflow
    await page.getByRole("button", { name: "New workflow" }).first().click();
    const newDialog = page.getByRole("dialog", { name: "New workflow" });
    await newDialog.getByLabel("Workflow name").fill("Set If Flow");
    await newDialog.getByRole("button", { name: "Create" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/workflows/[0-9a-f-]{36}$`));
    const workflowUrl = page.url();
    const workflowId = workflowUrl.split("/workflows/")[1]!;

    // 1. Build Manual -> Set (text, number, boolean, expression) -> If (greaterThan)
    await page.getByRole("button", { name: "Manual trigger", exact: true }).click();
    await nodeByName(page, "Manual trigger").click();

    await page.getByRole("button", { name: "Add step" }).click();
    await page.getByRole("option", { name: /^Set/ }).click();
    await expect(nodeByName(page, "Set")).toBeVisible();

    const settings = page.getByRole("complementary", { name: "Step settings" });
    await nodeByName(page, "Set").click();
    await expect(settings).toBeVisible();

    // Row 1: text
    await settings.getByRole("button", { name: "+ Add value" }).click();
    await settings.getByLabel("Value 1 key").fill("label");
    await settings.getByLabel("Value 1 value").fill("vip-lead");

    // Row 2: number
    await settings.getByRole("button", { name: "+ Add value" }).click();
    await settings.getByLabel("Value 2 key").fill("score");
    await settings.getByLabel("Value 2 type").selectOption("number");
    await settings.getByLabel("Value 2 value").fill("85");

    // Row 3: boolean
    await settings.getByRole("button", { name: "+ Add value" }).click();
    await settings.getByLabel("Value 3 key").fill("active");
    await settings.getByLabel("Value 3 type").selectOption("boolean");
    await settings.getByLabel("Value 3 value").selectOption("true");

    // Row 4: expression
    await settings.getByRole("button", { name: "+ Add value" }).click();
    await settings.getByLabel("Value 4 key").fill("greeting");
    await settings.getByLabel("Value 4 value").fill("Hi {{ $json.name }}");

    // Add If step connected after Set
    await nodeByName(page, "Set").click();
    await page.getByRole("button", { name: "Add step" }).click();
    await page.getByRole("option", { name: /^If/ }).click();
    await expect(nodeByName(page, "If")).toBeVisible();

    await nodeByName(page, "If").click();
    await settings.getByLabel("Field").fill("score");
    await settings.getByLabel("Condition").selectOption("greaterThan");
    await expect(settings.getByLabel("Value type")).toHaveValue("number");
    await settings.getByLabel("Value", { exact: true }).fill("50");

    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 5_000 });

    // Reload and verify every Set and If value persisted
    await page.reload();
    await expect(nodeByName(page, "Set")).toBeVisible();
    await nodeByName(page, "Set").click();
    await expect(settings.getByLabel("Value 1 key")).toHaveValue("label");
    await expect(settings.getByLabel("Value 1 value")).toHaveValue("vip-lead");
    await expect(settings.getByLabel("Value 2 key")).toHaveValue("score");
    await expect(settings.getByLabel("Value 2 type")).toHaveValue("number");
    await expect(settings.getByLabel("Value 2 value")).toHaveValue("85");
    await expect(settings.getByLabel("Value 3 key")).toHaveValue("active");
    await expect(settings.getByLabel("Value 3 type")).toHaveValue("boolean");
    await expect(settings.getByLabel("Value 3 value")).toHaveValue("true");
    await expect(settings.getByLabel("Value 4 key")).toHaveValue("greeting");
    await expect(settings.getByLabel("Value 4 value")).toHaveValue("Hi {{ $json.name }}");

    await nodeByName(page, "If").click();
    await expect(settings.getByLabel("Field")).toHaveValue("score");
    await expect(settings.getByLabel("Condition")).toHaveValue("greaterThan");
    await expect(settings.getByLabel("Value type")).toHaveValue("number");
    await expect(settings.getByLabel("Value", { exact: true })).toHaveValue("50");

    // Run workflow and verify Set output + If true branch
    await page.getByRole("button", { name: "Run", exact: true }).click();
    const runDialog = page.getByRole("dialog", { name: "Test data" });
    await runDialog.getByRole("textbox").fill('{"name":"Dana"}');
    await runDialog.getByRole("button", { name: "Run" }).click();
    await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
    await expect(page.getByRole("status")).toHaveText("Succeeded", { timeout: 20_000 });

    const resultsPanel = page.getByRole("complementary", { name: "Run results" });
    await resultsPanel.getByRole("option", { name: /Set/ }).click();
    await expect(resultsPanel.getByText("Hi Dana")).toBeVisible();
    await resultsPanel.getByRole("option", { name: /If/ }).click();
    await expect(resultsPanel.getByText("Took the true branch")).toBeVisible();
    await page.getByRole("button", { name: "Close run" }).click();

    // 2. An unclosed "{{" in a Set value shows exactly "1 problem" (not 2)
    await nodeByName(page, "Set").click();
    await settings.getByLabel("Value 4 value").fill("Hi {{ $json.name");
    await expect(page.getByRole("status")).toHaveText("1 problem", { timeout: 5_000 });
    // Restore valid expression
    await settings.getByLabel("Value 4 value").fill("Hi {{ $json.name }}");
    await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 5_000 });

    // 3. Through the API, save a Set step with object + list, and an HTTP request step with
    //    numeric query value 5 and http://my_host/items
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

    const wfBeforeRes = await request.get(
      `${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const wfBefore = (await wfBeforeRes.json()) as { revision: number };

    const putRes = await request.put(
      `${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: {
          name: "Set If Flow",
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
                id: "s1",
                type: "set",
                name: "Set",
                parameters: {
                  values: {
                    meta: { tier: "gold", count: 3 },
                    tags: ["vip", "fast"],
                    note: "initial",
                  },
                  keepInput: true,
                },
                position: { x: 340, y: 120 },
              },
              {
                id: "if1",
                type: "if",
                name: "If",
                parameters: { path: "score", operator: "greaterThan", value: 50 },
                position: { x: 640, y: 120 },
              },
              {
                id: "h1",
                type: "httpRequest",
                name: "HTTP request",
                parameters: {
                  method: "GET",
                  url: "http://my_host/items",
                  query: { page: 5 },
                  timeoutMs: 10000,
                  followRedirects: true,
                },
                position: { x: 940, y: 120 },
              },
            ],
            edges: [
              { source: "t1", sourceOutput: "main", target: "s1" },
              { source: "s1", sourceOutput: "main", target: "if1" },
              { source: "if1", sourceOutput: "true", target: "h1" },
            ],
          },
        },
      },
    );
    expect(putRes.status()).toBe(200);

    await page.reload();
    await expect(nodeByName(page, "HTTP request")).toBeVisible();

    // 4. Opening each step and waiting does not change the workflow's revision
    const revCheckBefore = (
      (await (
        await request.get(`${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
      ).json()) as { revision: number }
    ).revision;

    await nodeByName(page, "Start").click();
    await nodeByName(page, "Set").click();
    await expect(settings.getByText("This value can't be edited here")).toHaveCount(2);
    await nodeByName(page, "If").click();
    await nodeByName(page, "HTTP request").click();
    // 5. Server-only error for http://my_host/items appears inside HTTP request settings panel
    await expect(settings.getByText("Enter a valid http or https URL")).toBeVisible();

    await page.waitForTimeout(1_500);
    const revCheckAfter = (
      (await (
        await request.get(`${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
      ).json()) as { revision: number }
    ).revision;
    expect(revCheckAfter).toBe(revCheckBefore);

    // 6. Edit only the URL on HTTP request -> numeric query value 5 stays number 5 in the API
    await settings.getByLabel("URL").fill("https://api.example.com/items");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 5_000 });

    // 7. Edit another row on Set ("note", row 2 in jsonb key order) -> object and list remain unchanged in the API
    await nodeByName(page, "Set").click();
    await settings.getByLabel("Value 2 value").fill("edited-note");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });

    const wfFinal = (await (
      await request.get(`${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
    ).json()) as {
      graph: { nodes: Array<{ id: string; parameters: Record<string, unknown> }> };
    };
    const savedSet = wfFinal.graph.nodes.find((n) => n.id === "s1")!;
    expect(savedSet.parameters.values).toEqual({
      meta: { tier: "gold", count: 3 },
      tags: ["vip", "fast"],
      note: "edited-note",
    });
    const savedHttp = wfFinal.graph.nodes.find((n) => n.id === "h1")!;
    expect((savedHttp.parameters.query as Record<string, unknown>).page).toBe(5);

    // 7b. Untouched fields & text body preservation: save HTTP with method "post" and text body
    //     "{{ $json.body }}", edit only URL -> method & body stay unchanged; change method to PUT
    //     -> body stays unchanged and status is "Ready".
    const wfBeforeFix1 = (await (
      await request.get(`${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
    ).json()) as {
      revision: number;
      graph: { nodes: Array<Record<string, unknown>>; edges: unknown[] };
    };

    const updatedNodes = wfBeforeFix1.graph.nodes.map((node) =>
      node.id === "h1"
        ? {
            ...node,
            parameters: {
              method: "post",
              url: "https://api.example.com/v1",
              body: "{{ $json.body }}",
              timeoutMs: 10000,
              followRedirects: true,
            },
          }
        : node,
    );
    const putFix1Res = await request.put(
      `${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: {
          name: "Set If Flow",
          revision: wfBeforeFix1.revision,
          graph: { nodes: updatedNodes, edges: wfBeforeFix1.graph.edges },
        },
      },
    );
    expect(putFix1Res.status()).toBe(200);

    await page.reload();
    await expect(nodeByName(page, "HTTP request")).toBeVisible();
    await nodeByName(page, "HTTP request").click();
    await expect(settings.getByLabel("Body (JSON)")).toHaveValue('"{{ $json.body }}"');

    await settings.getByLabel("URL").fill("https://api.example.com/v2");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });

    const wfAfterUrl = (await (
      await request.get(`${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
    ).json()) as {
      graph: { nodes: Array<{ id: string; parameters: Record<string, unknown> }> };
    };
    const httpAfterUrl = wfAfterUrl.graph.nodes.find((n) => n.id === "h1")!;
    expect(httpAfterUrl.parameters.method).toBe("post");
    expect(httpAfterUrl.parameters.body).toBe("{{ $json.body }}");

    await settings.getByLabel("Method").selectOption("PUT");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("status")).toHaveText("Ready", { timeout: 5_000 });

    const wfAfterPut = (await (
      await request.get(`${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
    ).json()) as {
      graph: { nodes: Array<{ id: string; parameters: Record<string, unknown> }> };
    };
    const httpAfterPut = wfAfterPut.graph.nodes.find((n) => n.id === "h1")!;
    expect(httpAfterPut.parameters.method).toBe("PUT");
    expect(httpAfterPut.parameters.body).toBe("{{ $json.body }}");

    // 8. Viewer sees all Set and If fields disabled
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
      await viewerPage.getByLabel("Display name").fill("Schema2 Viewer");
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
      await expect(nodeByName(viewerPage, "Set")).toBeVisible();

      const viewerSettings = viewerPage.getByRole("complementary", { name: "Step settings" });
      await viewerPage.keyboard.press("Control+k");
      const viewerPalette = viewerPage.getByRole("dialog", { name: "Command palette" });
      await viewerPalette.getByRole("combobox", { name: "Search commands" }).fill("Open Set");
      await viewerPage.keyboard.press("Enter");
      await expect(viewerSettings.getByLabel("Value 2 key")).toBeDisabled();
      await expect(viewerSettings.getByLabel("Value 2 type")).toBeDisabled();
      await expect(viewerSettings.getByLabel("Value 2 value")).toBeDisabled();
      await expect(viewerSettings.getByLabel("Keep the incoming data")).toBeDisabled();

      await viewerPage.keyboard.press("Control+k");
      await viewerPalette.getByRole("combobox", { name: "Search commands" }).fill("Open If");
      await viewerPage.keyboard.press("Enter");
      await expect(viewerSettings.getByLabel("Field")).toBeDisabled();
      await expect(viewerSettings.getByLabel("Condition")).toBeDisabled();
      await expect(viewerSettings.getByLabel("Value type")).toBeDisabled();
      await expect(viewerSettings.getByLabel("Value", { exact: true })).toBeDisabled();
    } finally {
      await viewerContext.close();
    }

    expect(errors).toEqual([]);
  } finally {
    await ownerContext.close();
  }
});
