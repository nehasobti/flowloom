# ADR 0011: Web App Shell, Workspaces, and Invitation Flow

- Status: Accepted
- Date: 2026-12-16

## Context

With server-side session cookies in place (ADR 0010), signed-in users need an application shell to create and switch between workspaces, invite teammates as owners or admins, and accept one-time workspace invitations without leaking invitation tokens to server logs or browser history.

## Decision

1. **Routes and workspace resolution:**
   - `/` loads the signed-in user and workspace list on the server: if the user belongs to at least one workspace, it redirects to `/w/<first-slug>`; otherwise it renders the AppShell with the `"Create your first workspace"` form.
   - `/workspaces/new` renders the workspace creation form inside the AppShell.
   - `/w/[slug]` looks up the workspace by `slug` in `GET /api/v1/workspaces` (returning Next.js `notFound()` when missing or not a member), displays the workspace name and current role, and renders the `"Invite a member"` form only for `owner` and `admin`.
   - `/invite` is a public route in `web/src/proxy.ts` so signed-out recipients can open an invitation link, authenticate, and return to accept it.
2. **App shell and WAI-ARIA Menu component:** Signed-in pages share a top-bar `AppShell` with the product name, a workspace switcher, and a user menu (`ThemeToggle` and `Log out`). Both menus use a dedicated accessible `Menu` component (`web/src/components/Menu.tsx`) following the WAI-ARIA menu button pattern (`aria-haspopup`, `aria-expanded`, arrow-key navigation, `Enter`/`Space`, `Escape` returning focus, and outside-click dismissal). No sidebar or placeholder links for unbuilt features are rendered.
3. **Invitation token in URL fragment (`/invite#<token>`):** Invitation links place the 43-character one-time token in the URL fragment rather than a query parameter. Browsers never send URL fragments in HTTP requests, so the token is never written to web server, proxy, or CDN access logs. When `/invite` mounts on the client, it reads `window.location.hash` and immediately clears the fragment with `window.history.replaceState` so it does not remain in browser history. Signed-out visitors store the token temporarily in `sessionStorage` (`flowloom-invite`) across `/login?next=%2Finvite` or `/signup?next=%2Finvite`, and clear it upon successful acceptance.
4. **Invitation link origin:** The read-only invitation link `<origin>/invite#<token>` is constructed using `window.location.origin` in `InviteMemberForm` rather than server `Host`/`X-Forwarded-Host` headers, avoiding header-spoofing risks while working across local ports and reverse proxies. The token is shown only in the immediate creation response state and is never persisted by the web app.
5. **Known limits:** The workspace page does not yet display a member list or pending invitations list because the backend does not expose those endpoints in Phase 1. On `409 Already a member` during `/invite` acceptance, the backend does not return the workspace slug, so the page links to the workspace when the user belongs to a single workspace and falls back to `/` otherwise.

## Consequences

- Invitation tokens never appear in HTTP server logs, `Referer` headers, or browser history after initial load.
- All workspace and invitation API calls stay strictly inside `web/src/lib/server/backend.ts` and Next.js Server Actions, preserving the BFF security boundary from ADR 0010.
- The `Menu` component and `AppShell` provide a minimal, keyboard-accessible foundation that later phases can extend as backend endpoints arrive.
