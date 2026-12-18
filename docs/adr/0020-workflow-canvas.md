# ADR 0020: Workflows Page and React Flow Canvas View

## Status

Accepted

## Context

Under the product-screens-first delivery rule, Phase 3 delivers the first visible slice of the workflow editor: listing and creating workflows inside a workspace and rendering a workflow graph on an interactive canvas.

## Decision

1. **Workspace routing and navigation**
   - `/w/[slug]` becomes the workspace's **Workflows** page (list, empty state, and New Workflow dialog).
   - The member invitation UI moves unchanged to `/w/[slug]/members`.
   - `AppShell` displays a keyboard-accessible left navigation bar (`Workflows`, `Members`) whenever a workspace is active.
   - `/w/[slug]/workflows/[workflowId]` renders the workflow canvas. `workflowId` is validated as a UUID before calling the backend; invalid or missing workflows return `notFound()`, and `403` renders a dedicated `"You don't have access"` screen.

2. **Server-component data flow (BFF)**
   - All workflow reads (`listWorkflows`, `getWorkflow`) happen in Next.js Server Components using the HttpOnly `fl_at` session cookie via `lib/server/backend.ts`.
   - Creating a workflow (`createWorkflowAction`) is a Next.js Server Action. Browser JavaScript never talks directly to the backend API or sees auth tokens.

3. **View-only React Flow canvas first**
   - Adopted `@xyflow/react` `13.1.0` (exact pin; satisfies pnpm's default `minimumReleaseAge` policy) for pan, zoom, minimap, controls, and custom node rendering.
   - Nodes are non-draggable and non-connectable in this first slice; step editing and draft autosave follow in subsequent Phase 3 tasks.
   - Pure mapping logic in `lib/canvas/graph-to-flow.ts` translates the backend `WorkflowGraph` and `GraphErrorResponse[]` into React Flow nodes, edges, port handles, `If` branch labels (`true` / `false`), and node error badges.
   - All React Flow chrome (controls, minimap, dotted background, edges, custom node cards) is styled exclusively with Flowloom's CSS custom-property design tokens for both light and dark themes. CSP `script-src` remains strictly nonce-based (`'unsafe-inline'` stays restricted to `style-src`).

4. **Lead routing example template**
   - The New Workflow dialog offers `"Blank"` or `"Example: lead routing"` (Manual trigger → Set `source: "website"` → If `amount > 100` → Set `tier: "vip"` / Set `tier: "standard"`), using the exact `SetNode` and `IfNode` parameter contracts from `nodes-core`.
   - Selecting the example creates the workflow and immediately saves the example graph against the initial revision before redirecting to the canvas.

## Consequences

- Users can create, browse, and visually inspect workflows in light and dark themes right away.
- The backend `WorkflowSummaryResponse` does not currently include draft validation status, so the workflows list displays workflow name and last-updated timestamp only; validation badges appear on the canvas page.
- Pure mapping in `graph-to-flow.ts` keeps React Flow rendering decoupled from backend DTOs and easy to unit-test.
