import { expect, test, type Page } from "@playwright/test";

const TEST_PASSWORD = "e2e-test-password-not-a-secret-123";

function collectErrors(page: Page, errors: string[], label: string): void {
  page.on("pageerror", (error) => {
    errors.push(`[${label} pageerror] ${error.message}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(`[${label} console.error] ${message.text()}`);
    }
  });
}

test("Phase 1 end-to-end: signup, create workspace, invite, accept, reuse, and keyboard logout", async ({
  browser,
}) => {
  const runId = `${Date.now()}`;
  const ownerEmail = `owner-${runId}@example.com`;
  const inviteeEmail = `invitee-${runId}@example.com`;
  const workspaceName = `E2E Team ${runId}`;
  const errors: string[] = [];

  const ownerContext = await browser.newContext();
  const inviteeContext = await browser.newContext();

  try {
    const ownerPage = await ownerContext.newPage();
    const inviteePage = await inviteeContext.newPage();
    collectErrors(ownerPage, errors, "owner");
    collectErrors(inviteePage, errors, "invitee");

    // b. Owner signs up and creates their first workspace
    await ownerPage.goto("/signup");
    await ownerPage.getByLabel("Display name").fill("E2E Owner");
    await ownerPage.getByLabel("Email").fill(ownerEmail);
    await ownerPage.getByLabel("Password").fill(TEST_PASSWORD);
    await ownerPage.getByRole("button", { name: "Create account" }).click();

    await expect(
      ownerPage.getByRole("heading", { name: "Create your first workspace" }),
    ).toBeVisible();

    await ownerPage.getByLabel("Workspace name").fill(workspaceName);
    const slugInput = ownerPage.getByLabel("Slug");
    await expect(slugInput).toHaveValue(`e2e-team-${runId}`);
    const slug = await slugInput.inputValue();
    expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);

    await ownerPage.getByRole("button", { name: "Create workspace" }).click();
    await expect(ownerPage).toHaveURL(new RegExp(`/w/${slug}$`));
    await ownerPage.getByRole("link", { name: "Members" }).click();
    await expect(ownerPage).toHaveURL(new RegExp(`/w/${slug}/members$`));
    await expect(ownerPage.getByText("Your role: owner")).toBeVisible();

    // c. Owner invites invitee as editor
    await ownerPage.getByLabel("Email").fill(inviteeEmail);
    await ownerPage.getByLabel("Role").selectOption("editor");
    await ownerPage.getByRole("button", { name: "Create invitation link" }).click();

    const inviteLinkInput = ownerPage.getByLabel("Invitation link");
    await expect(inviteLinkInput).toBeVisible();
    const inviteLink = await inviteLinkInput.inputValue();
    expect(inviteLink).toMatch(/\/invite#[A-Za-z0-9_-]{43}$/);

    // d. Invitee opens link in a fresh signed-out context, signs up, and accepts
    await inviteePage.goto(inviteLink);
    await expect(inviteePage).toHaveURL(/\/invite$/);
    expect(inviteePage.url()).not.toContain("#");

    await inviteePage.getByRole("link", { name: "Create an account" }).click();
    await inviteePage.getByLabel("Display name").fill("E2E Invitee");
    await inviteePage.getByLabel("Email").fill(inviteeEmail);
    await inviteePage.getByLabel("Password").fill(TEST_PASSWORD);
    await inviteePage.getByRole("button", { name: "Create account" }).click();

    await expect(inviteePage).toHaveURL(/\/invite$/);
    await inviteePage.getByRole("button", { name: "Accept invitation" }).click();

    await expect(inviteePage).toHaveURL(new RegExp(`/w/${slug}$`));
    await inviteePage.getByRole("link", { name: "Members" }).click();
    await expect(inviteePage).toHaveURL(new RegExp(`/w/${slug}/members$`));
    await expect(inviteePage.getByText("Your role: editor")).toBeVisible();
    await expect(inviteePage.getByRole("heading", { name: "Invite a member" })).toHaveCount(0);

    // e. Invitee attempts to reuse the same invitation link
    await inviteePage.goto(inviteLink);
    await expect(inviteePage).toHaveURL(/\/invite$/);
    await inviteePage.getByRole("button", { name: "Accept invitation" }).click();
    await expect(
      inviteePage.getByText("This invitation is invalid, already used or expired."),
    ).toBeVisible();

    // f. Invitee logs out via keyboard in the user menu
    await inviteePage.goto(`/w/${slug}/members`);
    await expect(inviteePage.getByText("Your role: editor")).toBeVisible();

    const userMenuButton = inviteePage.getByRole("button", { name: "User menu" });
    await userMenuButton.focus();
    await inviteePage.keyboard.press("Enter");
    await inviteePage.keyboard.press("End");
    await inviteePage.keyboard.press("Enter");

    await expect(inviteePage).toHaveURL(/\/login$/);
    await inviteePage.goto(`/w/${slug}`);
    await expect(inviteePage).toHaveURL(/\/login\?next=/);

    // g. Owner's session is unaffected
    await ownerPage.reload();
    await expect(ownerPage.getByText("Your role: owner")).toBeVisible();

    // a. No page errors or console errors occurred across either browser context
    expect(errors).toEqual([]);
  } finally {
    await ownerContext.close();
    await inviteeContext.close();
  }
});
