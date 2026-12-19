# ADR 0023: Hand-Built Step Settings Forms for the First Editor Slice

## Status

Accepted

## Context

Phase 3 Step 4 adds a right-hand step settings panel so users can rename steps and configure Manual, Webhook, Set, If, and HTTP request nodes directly in the UI without editing JSON by hand. Schema-driven forms and expression fields belong to Phase 5 ("Editor complete") and Phase 4 ("Expression language completion").

## Decision

1. **Hand-built form per existing node type now; schema-driven forms in Phase 5**
   - Five node types exist today (`manualTrigger`, `webhookTrigger`, `set`, `if`, `httpRequest`), and `NodeExecutor` does not yet expose JSON schemas over the API.
   - `StepSettingsPanel` renders a dedicated, plain-English form for each of the five types, with pure validation in `lib/canvas/step-settings.ts` mirroring `SetNode`, `IfNode`, `HttpRequestNode`, and `GraphValidator` exactly.
   - In Phase 5, once the backend publishes node parameter JSON schemas and expression fields are wired in, these hand-built forms will be replaced by the schema-driven form renderer.

2. **Draft-friendly editing with "Needs setup" gating**
   - Invalid parameter edits still save to the draft through the existing 800 ms autosave queue so work in progress is never lost, while inline red field messages, a `"Needs setup"` amber tag on the node card, and the combined top-bar problem count keep **Run** disabled until every step is valid.
   - Invalid step names (blank, > 100 code points, or case-insensitive duplicate) are shown inline and not committed to the graph.

## Consequences

- Users can build and configure a complete branching workflow from scratch in the UI and run it immediately.
- Zero backend changes and zero new npm dependencies are needed for this slice.
- Validation rules are duplicated in one pure TypeScript module (`step-settings.ts`) until Phase 5 moves parameter schemas to the backend.
