# ADR 0009: Web Foundation, Design Tokens, and Tooling

- Status: Accepted
- Date: 2026-12-16

## Context

Flowloom's web editor and workspace interface will grow into a dense, keyboard-first Next.js application with dark and light themes, schema-driven forms, and a 60 fps canvas. Before adding authentication screens or API calls, the `web/` workspace needs a strict, reproducible foundation with zero-flash theming, accessible base components, explicit security headers, and automated CI checks.

## Decision

1. **Runtime and package management:** Target Node `26.15.0` (`web/.node-version` and `"engines": { "node": ">=26.15.0 <27" }`) and `pnpm` `12.29.0` (`packageManager` field in `web/package.json`). Pin every dependency in `web/package.json` to an exact version (no `^` or `~`) and commit `web/pnpm-lock.yaml`.
2. **Framework and TypeScript:** Use Next.js `16.5.1` (App Router), React `19.3.1`, React DOM `19.3.1`, and TypeScript `6.0.3` (the newest release supported by `eslint-config-next@16.5.1`'s `typescript: ">=4.8.4 <6.1.0"` peer constraint, as TypeScript 7 does not yet expose the JS compiler API). Pin `next` and `eslint-config-next` to `16.5.1` so `pnpm install` passes with pnpm's default `minimumReleaseAge` supply-chain policy without disabling or excluding any security checks; upgrade to a newer Next.js release in a later task once it is older than pnpm's minimum release age. Enable `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, and `@typescript-eslint/no-explicit-any: error`.
3. **Styling and typography:** Use CSS Modules with semantic global design tokens in `web/src/styles/tokens.css` (light and dark palettes verified at >= 4.5:1 WCAG 2.2 AA contrast by automated Vitest tests, plus `prefers-reduced-motion` zero-duration overrides). No Tailwind, CSS-in-JS, or third-party component library. Self-host Inter Variable from `@fontsource-variable/inter` so builds require no external font download.
4. **Zero-flash theme switching:** Apply the persisted or system theme (`prefers-color-scheme`) before first paint using a small inline script in the root layout (`THEME_INIT_SCRIPT`) carrying the per-request CSP nonce. `ThemeToggle` reads the persisted choice through `useSyncExternalStore` (server snapshot `"system"`, client snapshot from `localStorage`, subscribed to `storage` and `prefers-color-scheme` changes) so server HTML and first client render match without hydration mismatches and stay in sync across tabs.
5. **Security headers and per-request CSP nonces:** Generate a fresh random nonce per request in `web/src/proxy.ts` (Next.js 16's proxy convention, excluding static assets) and set `Content-Security-Policy` with `script-src 'self' 'nonce-<value>' 'strict-dynamic'` (adding `'unsafe-eval'` only in development) and `frame-ancestors 'none'`. Because every HTML response requires a fresh nonce, pages are dynamically rendered; this trade-off is expected and accepted. Configure `poweredByHeader: false`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, and `Permissions-Policy` denying camera, microphone, and geolocation in `web/next.config.ts`.
6. **Quality and CI:** Run ESLint (`--max-warnings=0`), Prettier (`endOfLine: "lf"`), TypeScript (`tsc --noEmit`), Vitest + Testing Library + jsdom, `next build`, and `pnpm check:csp` (which boots the production build and asserts CSP nonces on every `<script>` tag) in a dedicated `web` job in `.github/workflows/ci.yml`.

## Consequences

- Every pull request validates formatting, strict types, accessibility/contrast tests, and the production Next.js build independently of the backend job.
- Theme changes never flash the wrong palette on reload while keeping a strict production CSP.
- Adding new components or colour tokens automatically participates in WCAG AA contrast verification and strict linting.
