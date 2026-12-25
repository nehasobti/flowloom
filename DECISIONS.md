# Technology and Version Decisions

All backend versions are managed centrally in `backend/gradle/libs.versions.toml` (and the Gradle wrapper version in `backend/gradle/wrapper/gradle-wrapper.properties`).

| Tool / Plugin / Library | Version | Date Checked | Official Source |
| --- | --- | --- | --- |
| Java (Toolchain) | 21 | 2026-12-12 | https://adoptium.net/ / https://openjdk.org/projects/jdk/21/ |
| Gradle Wrapper | 9.9.4 | 2026-12-12 | https://services.gradle.org/distributions/gradle-9.9.4-bin.zip |
| JUnit (`org.junit:junit-bom`) | 6.1.3 | 2026-12-12 | https://github.com/junit-team/junit-framework/releases/tag/r6.1.3 |
| Spotless Gradle Plugin (`com.diffplug.spotless`) | 8.12.0 | 2026-12-12 | https://github.com/diffplug/spotless/releases/tag/gradle/8.12.0 |
| google-java-format | 2.0.0 | 2026-12-12 | https://github.com/google/google-java-format/releases/tag/v2.0.0 |
| ktlint | 1.8.0 | 2026-12-12 | https://github.com/ktlint/ktlint/releases/tag/1.8.0 (latest release under `com.pinterest.ktlint` coordinates supported by Spotless 8.12.0; ktlint 2.0.0 changed Maven coordinates) |
| `actions/checkout` | v7.0.1 (`3d3c42e5aac5ba805825da76410c181273ba90b1`) | 2026-12-12 | https://github.com/actions/checkout/releases/tag/v7.0.1 |
| `actions/setup-java` | v6.3.0 (`d1374f8ac74474200d16ef8ecee22c7ae7a51880`) | 2026-12-12 | https://github.com/actions/setup-java/releases/tag/v6.3.0 |
| `gradle/actions/setup-gradle` | v6.5.0 (`e8fca55a592a1b6a1217db26eec54c8faaf5aceb`) | 2026-12-12 | https://github.com/gradle/actions/releases/tag/v6.5.0 |
| Spring Boot (`org.springframework.boot` plugin & BOM) | 4.2.0 | 2026-12-12 | https://github.com/spring-projects/spring-boot/releases/tag/v4.2.0 |
| PostgreSQL (official Docker image) | `postgres:18.7` | 2026-12-13 | https://www.postgresql.org/docs/release/18.7/ and https://hub.docker.com/_/postgres |
| Flyway (`flyway-core`, `flyway-database-postgresql`) | 12.11.0 (from Spring Boot 4.2.0 BOM) | 2026-12-13 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| PostgreSQL JDBC Driver (`org.postgresql:postgresql`) | 42.7.14 (from Spring Boot 4.2.0 BOM) | 2026-12-13 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| Testcontainers (`testcontainers-postgresql`, `testcontainers-junit-jupiter`) | 2.0.5 (from Spring Boot 4.2.0 BOM) | 2026-12-13 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| Bouncy Castle (`org.bouncycastle:bcprov-jdk18on`) | 1.87 | 2026-12-13 | https://repo1.maven.org/maven2/org/bouncycastle/bcprov-jdk18on/maven-metadata.xml |
| Spring Security Crypto (`org.springframework.security:spring-security-crypto`) | 7.2.0 (from Spring Boot 4.2.0 BOM) | 2026-12-13 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| Spring JDBC (`org.springframework:spring-jdbc`) | 7.1.0 (from Spring Boot 4.2.0 BOM) | 2026-12-13 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| Spring Boot Security Starter (`spring-boot-starter-security`, `spring-boot-starter-security-test`) | 4.2.0 (Spring Security 7.2.0, from Spring Boot 4.2.0 BOM) | 2026-12-15 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| Spring Boot OAuth2 Resource Server Starter (`spring-boot-starter-security-oauth2-resource-server`) | 4.2.0 (Spring Security 7.2.0, from Spring Boot 4.2.0 BOM) | 2026-12-15 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| Jackson 3 Databind (`tools.jackson.core:jackson-databind`) | from Spring Boot 4.2.0 BOM | 2026-12-18 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| Apache HttpClient 5 (`org.apache.httpcomponents.client5:httpclient5`) | 5.6.5 (from Spring Boot 4.2.0 BOM) | 2026-12-18 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| ANTLR 4 (`org.antlr:antlr4`, `org.antlr:antlr4-runtime`) | 4.13.2 | 2026-12-18 | https://github.com/antlr/antlr4/releases/tag/4.13.2 |

The Gradle distribution checksum is pinned in `backend/gradle/wrapper/gradle-wrapper.properties` (`distributionSha256Sum`) and must be updated together with the Gradle version.

The PostgreSQL image tag (`postgres:18.7`) appears in `deploy/compose.yaml` and in `backend/persistence/src/testFixtures/java/io/flowloom/persistence/PostgresTestImages.java` and must be updated together.

Workflow graph property tests in `engine-core` use seeded JUnit 6 tests rather than jqwik; see [ADR 0013](docs/adr/0013-workflow-graph-model.md).

Workflow draft storage, optimistic revisions, and JSONB serialization are documented in [ADR 0014](docs/adr/0014-workflow-drafts.md).

Workflow run execution, PostgreSQL `SKIP LOCKED` job queue, leases, and fencing are documented in [ADR 0015](docs/adr/0015-run-execution.md).

Outbound HTTP transport, SSRF protection, webhook triggers, and the transactional outbox are documented in [ADR 0016](docs/adr/0016-http-webhooks-outbox.md).

Expression language grammar, parser, AST, UTF-16 spans, safety limits, and JaCoCo coverage gate are documented in [ADR 0017](docs/adr/0017-expression-parser.md).

Expression evaluator value model, DECIMAL128 semantics, optional chaining, limits, and template rendering are documented in [ADR 0018](docs/adr/0018-expression-evaluator.md).

Standard expression function library (82 functions), signatures, ReDoS budget, and generated docs are documented in [ADR 0019](docs/adr/0019-expression-functions.md).

Workflows page, workspace navigation, and view-only React Flow canvas are documented in [ADR 0020](docs/adr/0020-workflow-canvas.md).

Canvas run trigger, polling run view, JSON tree truncation limits, and worker requirements are documented in [ADR 0021](docs/adr/0021-run-view.md).

Interactive canvas editing, connection rules, and sequential draft autosave are documented in [ADR 0022](docs/adr/0022-canvas-editing.md).

Hand-built step settings forms, client-side parameter validation, and "Needs setup" gating are documented in [ADR 0023](docs/adr/0023-step-settings-panel.md).

Shown-once webhook addresses, `FLOWLOOM_PUBLIC_API_URL`, and webhook test runs are documented in [ADR 0024](docs/adr/0024-webhook-address-and-webhook-test-runs.md).

Runtime expression resolution in worker node parameters, available roots, and editor expression checks are documented in [ADR 0025](docs/adr/0025-expressions-in-node-parameters.md).

Live expression syntax checks (`POST /api/v1/expressions/validate`), save/run-time `EXPRESSION_INVALID` validation, and editor underlines are documented in [ADR 0026](docs/adr/0026-expression-syntax-checks.md).

Expression autocomplete suggestions (`GET /api/v1/expressions/functions`, plain combobox listbox, and run-sample field discovery) are documented in [ADR 0027](docs/adr/0027-expression-suggestions.md).

Server-side live expression preview (`POST .../runs/{runId}/preview` and shared `TemplateResolver`) is documented in [ADR 0028](docs/adr/0028-expression-preview.md).

Gradual expression type checking (`TypeChecker`, `StepOutputTypes`, `EXPRESSION_TYPE_ERROR`, and `POST .../expressions/check`) is documented in [ADR 0029](docs/adr/0029-expression-type-checker.md).

Command-pattern canvas undo and redo (200-step page-session history, 1-second settings/rename merging, and autosave integration) is documented in [ADR 0030](docs/adr/0030-undo-redo.md).

Server-driven node descriptors (`NodeDescriptor`, `GET /api/v1/node-types`), `localStorage` step favourites/recent, and `If`-branch Tab auto-connect are documented in [ADR 0031](docs/adr/0031-node-descriptors.md).

Command palette (`Ctrl/⌘+K`), keyboard shortcuts dialog (`?`), and the single pure-TypeScript command registry are documented in [ADR 0032](docs/adr/0032-command-palette.md).

Node parameter schemas (`ParameterSchema`, `GET /api/v1/node-types`) and schema-driven settings forms are documented in [ADR 0033](docs/adr/0033-parameter-schemas.md).

Step settings Data panel, custom-MIME drag/click field insertion, `"Load last run"`, and hidden-field problem removal are documented in [ADR 0034](docs/adr/0034-data-panel.md).

Expression editor static field shapes (`POST .../expressions/fields`), structured function `params`, signature help line, JSON-string-aware suggestions, and the shared larger editor dialog are documented in [ADR 0035](docs/adr/0035-expression-editor.md).

Workflow publishing (`workflow_versions`, `POST .../publish`, live webhook execution from published versions, and editor publish status/dialog) is documented in [ADR 0037](docs/adr/0037-publish.md).

Workflow versions list (`GET .../versions`), read-only version viewing (`?version=N`), and undoable draft restore (`ReplaceGraphCommand`) are documented in [ADR 0038](docs/adr/0038-versions.md).

## Design choices (one line each)

- Hexagonal modules (`engine-core`, `expression`, `node-sdk` free of Spring, database and HTTP code), enforced by `HexagonalArchitectureTest`, to keep the engine testable and replaceable. ADR 0001.
- Web talks to the API only through Next.js server actions with an HttpOnly access-token cookie; the CSP blocks in-page calls to the API origin, so tokens never reach browser JavaScript. ADRs 0009, 0010, 0021.
- One validation entry point (`WorkflowValidation` = graph rules + expression checks) is used for save, manual runs and webhook runs, so the editor and the server never disagree. ADR 0026.
- Drafts with problems can still be saved; problems only block runs, so work is never lost. ADRs 0014, 0026.
- Expressions are resolved in the worker just before a step runs, with `$env` and `$vars` empty for now. ADR 0025.
- One parser and one evaluator (Java) serve runs, live checks, suggestions and previews through backend endpoints, instead of a second TypeScript parser. ADRs 0026–0028.
- Expression error messages never include data values; they name the field, the reason and the position. ADRs 0025, 0026.
- Live checks and previews wait 400 ms after typing stops and ignore stale answers; a network failure shows nothing instead of blocking the user. ADRs 0026, 0028.
- The function list (`GET /api/v1/expressions/functions`) is built from `StandardFunctions.registry()`, the same source as the generated `docs/expression-functions.md`. ADR 0027.
- Field suggestions show field names and types from the open run, never values. ADR 0027.
- Previews run on the server against the user's own run data, which they can already see in run results; nothing is logged. ADR 0028.
- The type checker reports an error only when it is certain; unknown data is type `Any`. Node output types are hand-coded per node type until nodes declare output schemas. ADR 0029.
- Webhook tokens are stored as SHA-256 and the address is shown once; `FLOWLOOM_PUBLIC_API_URL` builds the shown address. ADR 0024.
- Canvas end-to-end tests wait for element positions to settle before dragging (`waitForStableBox`), because the canvas re-fits after panels open.
- Canvas undo and redo use the command pattern in client page-session memory (200 steps, 1-second merge for same-step settings/rename edits) and save through the existing draft autosave path without backend changes. ADR 0030.
- The Add Step panel loads step descriptors from `GET /api/v1/node-types` with no local fallback; favourites and the last 5 recent step type names are stored in `localStorage` via `useSyncExternalStore`. ADR 0031.
- The command palette (`Ctrl/⌘+K`), shortcuts dialog (`?`), and canvas keyboard handler all read one pure-TypeScript registry (`command-registry.ts`), sharing `search-rank.ts` and `theme-preference.ts`. ADR 0032.
- Nodes publish declarative `ParameterSchema` metadata in `node-sdk` (all 5 built-in nodes, non-null), serialized as JSON Schema draft 2020-12 (`x-flowloom` UI metadata) on `GET /api/v1/node-types`; `security` reads `CoreNodes.descriptors()` (never `execute()`) to enforce `PARAMETER_INVALID` on save/run, `SchemaForm.tsx` + `schema-fields/` renders every step's settings by widget with no built-in fallback schema, untouched/read-only JSON values are preserved on edit, and `node-types.json` + `*-parameter-cases.json` keep Java and TypeScript aligned. ADR 0033.
- The step settings panel includes a collapsible Data panel (≤45% height, `localStorage` state, `Fields`/`Table`/`JSON` views, `"Load last run"` into `effectiveSampleRun`) that inserts field expressions via click or custom-MIME (`application/x-flowloom-data-field`, never `text/plain`) drag-and-drop decided strictly by field kind/format, and hidden fields with problems offer an undoable `"Remove <label>"` button. ADR 0034.
- Expression suggestions combine static draft shapes from `POST .../expressions/fields` (backed by `StepOutputTypes.forGraph`) with loaded run data, decode/escape JSON body strings via `data-insert.ts`, display a live function parameter help line powered by `params` on `GET /api/v1/expressions/functions`, and open a shared larger editor dialog (`ExpressionEditorDialog`) beside every expression-accepting setting. ADR 0035.
- Single-step testing (`POST /api/v1/workspaces/{ws}/workflows/{wf}/steps/{nodeId}/test`) runs through the existing PostgreSQL job queue and worker with `trigger_type = 'step_test'`, `max_attempts = 1`, optional read-only `source_run_id` for upstream `$node`/`$trigger` context, no downstream planning (`RunPlanner.nextNodes`), and exclusion from run lists; the editor shares `JsonInputPopover` with `TestDataPopover`, polls via `useRunPolling`, and keeps per-step results in page memory inside `DataPanel`. ADR 0036.
- Workflow publishing (`V8__workflow_versions.sql`, `POST /api/v1/workspaces/{ws}/workflows/{wf}/publish`) saves immutable snapshots enforced by a PostgreSQL `BEFORE UPDATE` trigger and same-workflow composite FKs, computes `hasUnpublishedChanges` via PostgreSQL `jsonb` graph comparison, switches live `POST /api/v1/hooks/{token}` calls to run only the published version (`409 workflow_not_published` if unpublished or missing the webhook step), and replaces the editor's draft revision badge with live publish status and a `PublishDialog` that flushes pending autosave first. ADR 0037.
- Workflow versions history (`GET .../versions?limit=&before=` and `GET .../versions/{versionNumber}`) uses single-query keyset pagination over `V8`'s `(workflow_id, version_number)` index (never selecting `graph` in the list), turns the top-bar publish badge into a clickable `VersionsDropdown` (plus `"Show versions"` in the command palette), opens versions read-only at `?version=N` (mutually exclusive with `?run=`), and restores via `ReplaceGraphCommand` through the existing undo/redo and draft autosave path with no restore endpoint. ADR 0038.

### Decisions that deserve an ADR but have none yet

- The 2026-12-18 delivery-order change (screens first; every task must change the UI). Recorded only in the section below.
- Editor expression support through backend endpoints instead of the SPEC's TypeScript ANTLR target. Spread over ADRs 0026–0028, with no single ADR that names the deviation.
- Test conventions for the canvas (`waitForStableBox`, `--repeat-each` for new end-to-end specs).

## Delivery order

2026-12-18: the build order changed to product screens first. Every task from now on must change something visible in the app; the editor's first slice (workflows page, canvas, run button and results, step editing, settings forms) comes next, and the rest of the expression work (type checker, validation endpoint, expressions in node fields) follows it. Reason: after 20 tasks the app showed only sign-up, workspaces and invites, although workflows could already run through the API.

## Web

All web dependencies are pinned to exact versions in `web/package.json` and locked in `web/pnpm-lock.yaml`.

| Tool / Library | Version | Date Checked | Official Source |
| --- | --- | --- | --- |
| Node.js | 26.15.0 | 2026-12-16 | https://nodejs.org/ (pinned in `web/.node-version` and `web/package.json` `engines`) |
| pnpm | 12.29.0 | 2026-12-16 | https://registry.npmjs.org/pnpm/latest |
| Next.js (`next`) | 16.5.1 | 2026-12-16 | https://registry.npmjs.org/next/16.5.1 (pinned to 16.5.1 to satisfy pnpm's default `minimumReleaseAge` supply-chain policy; upgrade to a newer Next.js in a later task once it is older than the minimum release age) |
| React (`react`, `react-dom`) | 19.3.1 | 2026-12-16 | https://registry.npmjs.org/react/19.3.1 |
| TypeScript (`typescript`) | 6.0.3 | 2026-12-16 | https://registry.npmjs.org/eslint-config-next/16.5.1 (newest version matching `eslint-config-next@16.5.1` peer range `>=4.8.4 <6.1.0`; TypeScript 7 lacks the JS compiler API) |
| `@fontsource-variable/inter` | 5.3.2 | 2026-12-16 | https://registry.npmjs.org/@fontsource-variable/inter/latest |
| `@types/node` | 26.6.12 | 2026-12-16 | https://registry.npmjs.org/@types/node/latest |
| `@types/react` | 19.3.4 | 2026-12-16 | https://registry.npmjs.org/@types/react/latest |
| `@types/react-dom` | 19.3.0 | 2026-12-16 | https://registry.npmjs.org/@types/react-dom/latest |
| ESLint (`eslint`) | 10.17.0 | 2026-12-16 | https://registry.npmjs.org/eslint/latest |
| `eslint-config-next` | 16.5.1 | 2026-12-16 | https://registry.npmjs.org/eslint-config-next/16.5.1 (matched to `next@16.5.1`) |
| Prettier (`prettier`) | 3.10.3 | 2026-12-16 | https://registry.npmjs.org/prettier/latest |
| Vitest (`vitest`) | 5.1.2 | 2026-12-16 | https://registry.npmjs.org/vitest/latest |
| `@testing-library/react` | 16.3.3 | 2026-12-16 | https://registry.npmjs.org/@testing-library/react/latest |
| `@testing-library/user-event` | 14.6.15 | 2026-12-16 | https://registry.npmjs.org/@testing-library/user-event/latest |
| `jsdom` | 31.3.0 | 2026-12-16 | https://registry.npmjs.org/jsdom/latest |
| `actions/setup-node` | v7.2.0 (`8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce`) | 2026-12-16 | https://github.com/actions/setup-node/releases/tag/v7.2.0 |
| `pnpm/action-setup` | v6.1.1 (`73e46992e05b19abd31f2f3c20e0e7370d762115`) | 2026-12-16 | https://github.com/pnpm/action-setup/releases/tag/v6.1.1 |
| `@playwright/test` | 1.66.0 | 2026-12-10 | https://registry.npmjs.org/@playwright/test/1.66.0 |
| `actions/upload-artifact` | v7.0.2 (`cf430e030ddbb5b0abf93d22962f4752f3646cd9`) | 2026-12-17 | https://github.com/actions/upload-artifact/releases/tag/v7.0.2 |
| `@xyflow/react` | 13.1.0 | 2026-12-18 | https://registry.npmjs.org/@xyflow/react/13.1.0 (published 2026-12-10T14:27:04Z) |
