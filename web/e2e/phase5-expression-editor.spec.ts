import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Locator,
  type Page,
} from "@playwright/test";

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

interface SeededWorkflow {
  page: Page;
  close: () => Promise<void>;
  slug: string;
  workspaceId: string;
  workflowId: string;
  workflowUrl: string;
  accessToken: string;
  errors: string[];
}

async function setupSeededWorkflow(
  browser: Browser,
  request: APIRequestContext,
  prefix: string,
  options?: { httpUrl?: string; httpBody?: unknown },
): Promise<SeededWorkflow> {
  const unique = `${Date.now()}${Math.floor(Math.random() * 10_000)}`;
  const ownerEmail = `${prefix}-owner-${unique}@example.com`;
  const slug = `${prefix}-${unique}`;
  const errors: string[] = [];

  const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const page = await context.newPage();
  collectErrors(page, errors);

  await page.goto("/signup");
  await page.getByLabel("Display name").fill("Expr Editor Owner");
  await page.getByLabel("Email").fill(ownerEmail);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();

  await page.getByLabel("Workspace name").fill(`Expr ${unique}`);
  await page.getByLabel("Slug").fill(slug);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));

  await page.getByRole("button", { name: "New workflow" }).first().click();
  const newDialog = page.getByRole("dialog", { name: "New workflow" });
  await newDialog.getByLabel("Workflow name").fill("Expression Editor Flow");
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

  const httpParams: Record<string, unknown> = {
    method: "POST",
    url: options?.httpUrl ?? "https://api.example.com/items",
    timeoutMs: 10000,
    followRedirects: true,
  };
  if (options?.httpBody !== undefined) {
    httpParams.body = options.httpBody;
  }

  const putRes = await request.put(
    `${API_URL}/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: {
        name: "Expression Editor Flow",
        revision: wfBefore.revision,
        graph: {
          nodes: [
            {
              id: "n_wh_secret_id",
              type: "webhookTrigger",
              name: "Incoming",
              parameters: {},
              position: { x: 40, y: 120 },
            },
            {
              id: "n_set_secret_id",
              type: "set",
              name: "Tag",
              parameters: {
                values: { city: "Paris", "first name": "Dana" },
                keepInput: true,
              },
              position: { x: 340, y: 120 },
            },
            {
              id: "n_http_secret_id",
              type: "httpRequest",
              name: "Post",
              parameters: httpParams,
              position: { x: 640, y: 120 },
            },
          ],
          edges: [
            { source: "n_wh_secret_id", sourceOutput: "main", target: "n_set_secret_id" },
            { source: "n_set_secret_id", sourceOutput: "main", target: "n_http_secret_id" },
          ],
        },
      },
    },
  );
  expect(putRes.status()).toBe(200);

  await page.reload();
  await expect(nodeByName(page, "Post")).toBeVisible();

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

test("Phase 5 expression editor: fields without a run, unusual names + Ctrl+Z, rename updates, and JSON body suggestions", async ({
  browser,
  request,
}) => {
  const env = await setupSeededWorkflow(browser, request, "expr-fields");
  const { page, errors } = env;

  try {
    const settings = page.getByRole("complementary", { name: "Step settings" });
    const listbox = page.getByRole("listbox", { name: "Expression suggestions" });

    // a. Without ever running: in HTTP request, $json. suggests city and first name
    await nodeByName(page, "Post").click();
    const urlInput = settings.getByLabel("URL");
    await urlInput.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("https://api.example.com/{{ $json.");
    await expect(listbox).toBeVisible({ timeout: 5_000 });
    await expect(listbox.getByRole("option", { name: /^city\b/ })).toBeVisible();
    await expect(listbox.getByRole("option", { name: /^first name\b/ })).toBeVisible();

    // No step IDs on screen
    const settingsText = await settings.innerText();
    expect(settingsText).not.toContain("n_wh_secret_id");
    expect(settingsText).not.toContain("n_set_secret_id");
    expect(settingsText).not.toContain("n_http_secret_id");

    // b. Choose "first name" -> $json["first name"]; Ctrl+Z -> text from before
    await listbox.getByRole("option", { name: /^first name\b/ }).click();
    await expect(urlInput).toHaveValue('https://api.example.com/{{ $json["first name"] }}');
    await page.keyboard.press("Control+z");
    await expect(urlInput).toHaveValue("https://api.example.com/{{ $json.");

    await urlInput.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("https://api.example.com/items");

    // a (part 2). In Set ("Tag"), $json. suggests body, headers, query from Webhook trigger
    await nodeByName(page, "Tag").click();
    const val1 = settings.getByLabel("Value 1 value");
    await val1.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("{{ $json.");
    await expect(listbox).toBeVisible({ timeout: 5_000 });
    await expect(listbox.getByRole("option", { name: /^body\b/ })).toBeVisible();
    await expect(listbox.getByRole("option", { name: /^headers\b/ })).toBeVisible();
    await expect(listbox.getByRole("option", { name: /^query\b/ })).toBeVisible();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("Paris");

    // c. Rename a Set value ("city" -> "hometown"): suggestions in Post follow without a run
    const key1 = settings.getByLabel("Value 1 key");
    await key1.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("hometown");

    await nodeByName(page, "Post").click();
    await urlInput.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("https://api.example.com/{{ $json.");
    await expect(listbox.getByRole("option", { name: /^hometown\b/ })).toBeVisible({
      timeout: 5_000,
    });
    await urlInput.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("https://api.example.com/items");

    // d. JSON body: in {"a":"{{ "} choose $node, Tag, .json, "first name" -> valid JSON & "Ready"
    const bodyInput = settings.getByLabel("Body (JSON)");
    await bodyInput.click();
    await page.keyboard.type('{"a":"{{ "}');
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(listbox).toBeVisible();
    await listbox.getByRole("option", { name: /^\$node\b/ }).click();
    await expect(bodyInput).toHaveValue('{"a":"{{ $node }}"}');

    await page.keyboard.type(".");
    await expect(listbox.getByRole("option", { name: /^Tag\b/ })).toBeVisible();
    await listbox.getByRole("option", { name: /^Tag\b/ }).click();
    await expect(bodyInput).toHaveValue('{"a":"{{ $node[\\"Tag\\"] }}"}');

    await expect(listbox.getByRole("option", { name: /^\.json\b/ })).toBeVisible();
    await listbox.getByRole("option", { name: /^\.json\b/ }).click();
    await expect(bodyInput).toHaveValue('{"a":"{{ $node[\\"Tag\\"].json }}"}');

    await page.keyboard.type(".");
    await expect(listbox.getByRole("option", { name: /^first name\b/ })).toBeVisible();
    await listbox.getByRole("option", { name: /^first name\b/ }).click();
    await expect(bodyInput).toHaveValue('{"a":"{{ $node[\\"Tag\\"].json[\\"first name\\"] }}"}');
    await expect(page.getByRole("status").first()).toHaveText("Ready", { timeout: 5_000 });

    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 expression editor: function help line, larger editor Escape/Tab/Done click, and live preview", async ({
  browser,
  request,
}) => {
  const env = await setupSeededWorkflow(browser, request, "expr-dialog");
  const { page, errors } = env;

  try {
    const settings = page.getByRole("complementary", { name: "Step settings" });

    // Function help line moves to 2nd parameter after comma
    await nodeByName(page, "Tag").click();
    const val1 = settings.getByLabel("Value 1 value");
    await val1.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("{{ replace('hi'");
    const helpLine = settings.getByRole("status");
    await expect(helpLine).toBeVisible();
    await expect(helpLine.locator("strong")).toHaveText(/text: string/);
    await page.keyboard.type(", ");
    await expect(helpLine.locator("strong")).toHaveText(/find: string/);
    await page.keyboard.press("Control+a");
    await page.keyboard.type("Paris");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });

    // Run workflow once so preview works inside larger editor
    await page.getByRole("button", { name: "Run", exact: true }).click();
    const runDialog = page.getByRole("dialog", { name: "Test request body" });
    await runDialog.getByRole("textbox").fill('{"city":"Lyon"}');
    await runDialog.getByRole("button", { name: "Run" }).click();
    await expect(page).toHaveURL(/\?run=[0-9a-f-]{36}$/);
    await expect(page.getByRole("status")).toHaveText(/Succeeded|Failed/, { timeout: 20_000 });
    await page.getByRole("button", { name: "Close run" }).click();
    await expect(page).not.toHaveURL(/\?run=/);

    // Larger editor Escape order: suggestions -> help line -> dialog, Step settings stay open
    await nodeByName(page, "Tag").click();
    await settings.getByRole("button", { name: "Open larger editor" }).first().click();
    const exprDialog = page.getByRole("dialog", { name: /city — Tag/ });
    await expect(exprDialog).toBeVisible();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("{{ replace($json.body.city, ");
    await expect(exprDialog.getByRole("listbox", { name: "Expression suggestions" })).toBeVisible();
    await expect(exprDialog.getByRole("status")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(exprDialog.getByRole("listbox", { name: "Expression suggestions" })).toHaveCount(
      0,
    );
    await expect(exprDialog.getByRole("status")).toBeVisible();
    await expect(exprDialog).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(exprDialog.getByRole("status")).toHaveCount(0);
    await expect(exprDialog).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(exprDialog).toHaveCount(0);
    await expect(settings).toBeVisible();

    // Fix 1 (d): Tab to Done, then Escape -> Step settings stay open and small box has focus
    await val1.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("Paris");
    await settings.getByRole("button", { name: "Open larger editor" }).first().click();
    await expect(exprDialog).toBeVisible();
    await page.keyboard.press("Tab");
    const doneBtn = exprDialog.getByRole("button", { name: "Done" });
    await expect(doneBtn).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(exprDialog).toHaveCount(0);
    await expect(settings).toBeVisible();
    await expect(val1).toBeFocused();

    // Fix 1 (e): Type "{{ " in larger editor, click Done with mouse -> closes and text stays "{{ "
    await settings.getByRole("button", { name: "Open larger editor" }).first().click();
    await expect(exprDialog).toBeVisible();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("{{ ");
    await expect(exprDialog.getByRole("listbox", { name: "Expression suggestions" })).toBeVisible();
    await exprDialog.getByRole("button", { name: "Done" }).click();
    await expect(exprDialog).toHaveCount(0);
    await expect(val1).toHaveValue("{{ ");

    // Live preview inside larger editor, click Done, reload -> persisted
    await settings.getByRole("button", { name: "Open larger editor" }).first().click();
    await expect(exprDialog).toBeVisible();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("City: {{ $json.body.city }}");
    await expect(exprDialog.getByText("Preview: City: Lyon")).toBeVisible({ timeout: 5_000 });
    await exprDialog.getByRole("button", { name: "Done" }).click();
    await expect(exprDialog).toHaveCount(0);
    await expect(val1).toHaveValue("City: {{ $json.body.city }}");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5_000 });

    await page.reload();
    await expect(nodeByName(page, "Tag")).toBeVisible();
    await nodeByName(page, "Tag").click();
    await expect(settings.getByLabel("Value 1 value")).toHaveValue("City: {{ $json.body.city }}");

    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 expression editor: native Ctrl+Z/Ctrl+Y and app Undo/Redo after larger editor", async ({
  browser,
  request,
}) => {
  const env = await setupSeededWorkflow(browser, request, "expr-undo", {
    httpUrl: "http://localhost:1/x",
    httpBody: { a: "one" },
  });
  const { page, errors } = env;

  try {
    const settings = page.getByRole("complementary", { name: "Step settings" });
    await nodeByName(page, "Post").click();
    const urlInput = settings.getByLabel("URL");
    await expect(urlInput).toHaveValue("http://localhost:1/x");

    // Fix 1 (a, case 1): clear URL, type "Hey you", open larger editor, type " there", Done,
    // then Ctrl+Z at least 4 times and Ctrl+Y
    await urlInput.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Backspace");
    await expect(urlInput).toHaveValue("");
    await page.keyboard.type("Hey you");
    await expect(urlInput).toHaveValue("Hey you");

    await settings.getByRole("button", { name: "Open larger editor" }).first().click();
    const urlDialog = page.getByRole("dialog", { name: /URL — Post/ });
    await expect(urlDialog).toBeVisible();
    await page.keyboard.type(" there");
    await urlDialog.getByRole("button", { name: "Done" }).click();
    await expect(urlDialog).toHaveCount(0);
    await expect(urlInput).toHaveValue("Hey you there");

    // 1st Ctrl+Z undoes everything typed in the dialog as one change
    await page.keyboard.press("Control+z");
    await expect(urlInput).toHaveValue("Hey you");
    // 2nd Ctrl+Z undoes "Hey you"
    await page.keyboard.press("Control+z");
    await expect(urlInput).toHaveValue("");
    // 3rd Ctrl+Z undoes clearing the initial URL
    await page.keyboard.press("Control+z");
    await expect(urlInput).toHaveValue("http://localhost:1/x");
    // 4th Ctrl+Z at bottom of stack keeps exact initial value (never damaged)
    await page.keyboard.press("Control+z");
    await expect(urlInput).toHaveValue("http://localhost:1/x");

    // Ctrl+Y brings each step back cleanly
    await page.keyboard.press("Control+y");
    await expect(urlInput).toHaveValue("");
    await page.keyboard.press("Control+y");
    await expect(urlInput).toHaveValue("Hey you");
    await page.keyboard.press("Control+y");
    await expect(urlInput).toHaveValue("Hey you there");

    // Fix 1 (a, case 2): type "abcdef", move cursor 2 left, open larger editor, choose suggestion,
    // close, then Ctrl+Z at least 4 times and Ctrl+Y
    await page.keyboard.press("Control+a");
    await page.keyboard.type("abcdef");
    await expect(urlInput).toHaveValue("abcdef");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");

    await settings.getByRole("button", { name: "Open larger editor" }).first().click();
    await expect(urlDialog).toBeVisible();
    await page.keyboard.type("{{ $json.");
    const dialogList = urlDialog.getByRole("listbox", { name: "Expression suggestions" });
    await expect(dialogList.getByRole("option", { name: /^city\b/ })).toBeVisible({
      timeout: 5_000,
    });
    await dialogList.getByRole("option", { name: /^city\b/ }).click();
    await urlDialog.getByRole("button", { name: "Done" }).click();
    await expect(urlDialog).toHaveCount(0);
    await expect(urlInput).toHaveValue("abcd{{ $json.cityef");

    await page.keyboard.press("Control+z");
    await expect(urlInput).toHaveValue("abcdef");
    await page.keyboard.press("Control+z");
    await expect(urlInput).toHaveValue("Hey you there");
    await page.keyboard.press("Control+z");
    await expect(urlInput).toHaveValue("Hey you");
    await page.keyboard.press("Control+z");
    await expect(urlInput).toHaveValue("");
    await page.keyboard.press("Control+y");
    await expect(urlInput).toHaveValue("Hey you");
    await page.keyboard.press("Control+y");
    await expect(urlInput).toHaveValue("Hey you there");
    await page.keyboard.press("Control+y");
    await expect(urlInput).toHaveValue("abcdef");
    await page.keyboard.press("Control+y");
    await expect(urlInput).toHaveValue("abcd{{ $json.cityef");

    // Fix 1 (b): JSON body native Ctrl+Z / Ctrl+Y after larger editor
    const bodyInput = settings.getByLabel("Body (JSON)");
    await bodyInput.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type('{"a":"hi"}');
    await expect(bodyInput).toHaveValue('{"a":"hi"}');

    const expandButtons = settings.getByRole("button", { name: "Open larger editor" });
    await expandButtons.last().click();
    const bodyDialog = page.getByRole("dialog", { name: /Body \(JSON\) — Post/ });
    await expect(bodyDialog).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.type("!");
    await bodyDialog.getByRole("button", { name: "Done" }).click();
    await expect(bodyDialog).toHaveCount(0);
    await expect(bodyInput).toHaveValue('{"a":"hi!"}');

    await page.keyboard.press("Control+z");
    await expect(bodyInput).toHaveValue('{"a":"hi"}');
    await page.keyboard.press("Control+y");
    await expect(bodyInput).toHaveValue('{"a":"hi!"}');

    // Fix 1 (c): App Undo / Redo buttons after larger editor edit
    await nodeByName(page, "Tag").click();
    const val1 = settings.getByLabel("Value 1 value");
    await expect(val1).toHaveValue("Paris");
    await settings.getByRole("button", { name: "Open larger editor" }).first().click();
    const tagDialog = page.getByRole("dialog", { name: /city — Tag/ });
    await expect(tagDialog).toBeVisible();
    await page.keyboard.type("ienne");
    await tagDialog.getByRole("button", { name: "Done" }).click();
    await expect(tagDialog).toHaveCount(0);
    await expect(val1).toHaveValue("Parisienne");

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(val1).toHaveValue("Paris");
    await page.getByRole("button", { name: "Redo" }).click();
    await expect(val1).toHaveValue("Parisienne");

    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

test("Phase 5 expression editor: viewer can open larger editor and cannot type", async ({
  browser,
  request,
}) => {
  const env = await setupSeededWorkflow(browser, request, "expr-viewer");
  const { slug, workspaceId, workflowUrl, accessToken, errors } = env;
  const viewerEmail = `expr-viewer-${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`;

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
      await viewerPage.getByLabel("Display name").fill("Expr Viewer");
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
      const viewerPalette = viewerPage.getByRole("dialog", { name: "Command palette" });
      await viewerPalette.getByRole("combobox", { name: "Search commands" }).fill("Open Tag");
      await viewerPage.keyboard.press("Enter");

      const viewerSettings = viewerPage.getByRole("complementary", { name: "Step settings" });
      await viewerSettings.getByRole("button", { name: "Open larger editor" }).first().click();
      const viewerDialog = viewerPage.getByRole("dialog", { name: /city — Tag/ });
      await expect(viewerDialog).toBeVisible();
      const viewerBox = viewerDialog.getByRole("combobox");
      await expect(viewerBox).toHaveValue("Paris");
      await viewerBox.click();
      await viewerPage.keyboard.type("blocked");
      await expect(viewerBox).toHaveValue("Paris");
    } finally {
      await viewerContext.close();
    }

    expect(errors).toEqual([]);
  } finally {
    await env.close();
  }
});

type CloseMethod = "done-click" | "done-enter" | "escape";

async function closeLargerEditor(page: Page, dialog: Locator, method: CloseMethod): Promise<void> {
  if (method === "done-click") {
    await dialog.getByRole("button", { name: "Done" }).click();
  } else if (method === "done-enter") {
    const doneBtn = dialog.getByRole("button", { name: "Done" });
    await doneBtn.focus();
    await page.keyboard.press("Enter");
  } else {
    for (let i = 0; i < 4; i++) {
      if ((await dialog.count()) === 0) {
        break;
      }
      await page.keyboard.press("Escape");
    }
  }
  await expect(dialog).toHaveCount(0);
}

for (const method of ["done-click", "done-enter", "escape"] as const) {
  test(`Phase 5 expression editor: native Ctrl+Z/Ctrl+Y on close (${method})`, async ({
    browser,
    request,
  }) => {
    const env = await setupSeededWorkflow(browser, request, `expr-close-${method}`, {
      httpUrl: "http://localhost:1/x",
      httpBody: { a: "one" },
    });
    const { page, errors } = env;

    try {
      const settings = page.getByRole("complementary", { name: "Step settings" });
      await nodeByName(page, "Post").click();
      const urlInput = settings.getByLabel("URL");
      const urlExpand = settings.getByRole("button", { name: "Open larger editor" }).first();
      const urlDialog = page.getByRole("dialog", { name: /URL — Post/ });

      // a. Add text in the middle
      await urlInput.click();
      await page.keyboard.press("Control+a");
      await page.keyboard.press("Backspace");
      await page.keyboard.type("abcdef");
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      await urlExpand.click();
      await expect(urlDialog).toBeVisible();
      await page.keyboard.type("XY");
      await closeLargerEditor(page, urlDialog, method);
      await expect(urlInput).toHaveValue("abcdXYef");
      await page.keyboard.press("Control+z");
      await expect(urlInput).toHaveValue("abcdef");
      await page.keyboard.press("Control+y");
      await expect(urlInput).toHaveValue("abcdXYef");

      // b. Delete two letters in the dialog
      await urlInput.click();
      await page.keyboard.press("Control+a");
      await page.keyboard.press("Backspace");
      await page.keyboard.type("abcdef");
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      await urlExpand.click();
      await expect(urlDialog).toBeVisible();
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Backspace");
      await closeLargerEditor(page, urlDialog, method);
      await expect(urlInput).toHaveValue("abef");
      await page.keyboard.press("Control+z");
      await expect(urlInput).toHaveValue("abcdef");
      await page.keyboard.press("Control+y");
      await expect(urlInput).toHaveValue("abef");

      // c. Choose a suggestion in the dialog
      await urlInput.click();
      await page.keyboard.press("Control+a");
      await page.keyboard.press("Backspace");
      await page.keyboard.type("abcdef");
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      await urlExpand.click();
      await expect(urlDialog).toBeVisible();
      await page.keyboard.type("{{ $json.");
      const dialogList = urlDialog.getByRole("listbox", { name: "Expression suggestions" });
      await expect(dialogList.getByRole("option", { name: /^city\b/ })).toBeVisible({
        timeout: 5_000,
      });
      await dialogList.getByRole("option", { name: /^city\b/ }).click();
      await closeLargerEditor(page, urlDialog, method);
      await expect(urlInput).toHaveValue("abcd{{ $json.cityef");
      await page.keyboard.press("Control+z");
      await expect(urlInput).toHaveValue("abcdef");
      await page.keyboard.press("Control+y");
      await expect(urlInput).toHaveValue("abcd{{ $json.cityef");

      // d. Add text inside a string in the JSON body
      const bodyInput = settings.getByLabel("Body (JSON)");
      await bodyInput.click();
      await page.keyboard.press("Control+a");
      await page.keyboard.type('{"a":"hi"}');
      await expect(bodyInput).toHaveValue('{"a":"hi"}');
      await settings.getByRole("button", { name: "Open larger editor" }).last().click();
      const bodyDialog = page.getByRole("dialog", { name: /Body \(JSON\) — Post/ });
      await expect(bodyDialog).toBeVisible();
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.type("!");
      await closeLargerEditor(page, bodyDialog, method);
      await expect(bodyInput).toHaveValue('{"a":"hi!"}');
      await page.keyboard.press("Control+z");
      await expect(bodyInput).toHaveValue('{"a":"hi"}');
      await page.keyboard.press("Control+y");
      await expect(bodyInput).toHaveValue('{"a":"hi!"}');

      expect(errors).toEqual([]);
    } finally {
      await env.close();
    }
  });
}
