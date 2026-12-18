# ADR 0019: Standard Expression Function Library

## Status

Accepted

## Context

Flowloom's expression language needs a rich, safe standard library covering strings, numbers, dates, arrays, objects, JSON, and encoding/utility helpers — without adding external dependencies to `expression` and without exposing ReDoS, unbounded allocation, or non-determinism.

## Decision

1. **Single-source signatures (`FunctionSignature`)**
   - Every `ExpressionFunction` declares a `FunctionSignature(name, category, params, returns, description, example, exampleResult)` using `ValueType` and `ParamSpec`.
   - `ExpressionFunction`'s `name()`, `minArgs()`, `maxArgs()`, and `isLambdaArg(int)` are derived directly from `signature()` via default methods so runtime arity checks, the upcoming type checker (Task 21), editor autocomplete (Phase 4), and `docs/expression-functions.md` can never drift out of sync.
   - `docs/expression-functions.md` is generated directly from `StandardFunctions.registry()` and verified by a unit test (`-Dflowloom.updateFunctionDocs=true` regenerates it).

2. **Null policy and clear errors**
   - Functions reject `null` arguments with a user-facing `FunctionException` (`"<fn>: argument <n> (<param>) must be <expected>, got null"`) unless explicitly null-tolerant (`type`, `isEmpty`, `toString`, `toJson`, plus `ANY` positions such as `reduce` initial value, `indexOf`/`contains` search target, and `get` default value).

3. **Determinism and time**
   - No `random` or `uuid` functions exist in the expression language. Only `now()` and `today(tz)` read `CallContext.clock()`.
   - Dates are represented as ISO-8601 strings: UTC with `"Z"` and milliseconds by default, or full numeric offset (`±HH:MM`) when an explicit IANA `tz` argument is supplied. `addDays` and `addMonths` perform calendar arithmetic in the target zone (preserving local wall-clock time across DST transitions), while `addHours` and `addMinutes` add exact elapsed time. Years are restricted to `1–9999`, patterns to 100 characters, and invalid IANA zones fail cleanly.

4. **Numeric rounding and bounds**
   - `round(n, digits)` and `formatNumber(n, decimals)` use `RoundingMode.HALF_UP` (so `round(2.5) = 3` and `round(-2.5) = -3`), matching user expectations for display/business rounding, while general arithmetic remains `DECIMAL128` (`HALF_EVEN`).
   - `pow(base, exp)` restricts `exp` to integers in `-1000..1000` and checks overflow/underflow at every squaring step.

5. **ReDoS-safe regular expressions**
   - Patterns are capped at 500 characters, restricted to flags `i`, `m`, `s`, and cached in a bounded thread-safe 256-entry LRU cache.
   - Matching runs over a `CharSequence` wrapper that counts `charAt` calls and aborts after 1,000,000 accesses per call with `"Pattern is too complex for this text"`.
   - After every regex call (`regexMatch`, `regexExtract`, `regexReplace`, including aborted calls), actual `charAt` accesses used are charged to the evaluation step budget at 1 step per 1,000 accesses (rounded up), preventing loops of moderately backtracking regex calls from bypassing the 100,000-step limit.
   - `regexReplace` validates `$` group references against the compiled pattern's group count before expanding.

6. **Pure-Java JSON parser, surrogate safety, and resource accounting**
   - `parseJson` is a pure-Java recursive-descent parser with max depth 64, duplicate-key rejection, bounded numbers (34 significant digits, `1e±308` checked before constructing `BigDecimal`), and position-bearing error messages.
   - Both `parseJson` and expression string literals reject lone UTF-16 surrogates (`\uD800`–`\uDFFF` not forming a valid high+low pair), ensuring evaluated strings are always valid Unicode accepted by PostgreSQL `jsonb`.
   - Every function charges steps proportional to work done (`1` per call, `+1` per array element, `n·log2(n)` for sorts, `+1` per 100 characters, `+1` per 1,000 regex `charAt` accesses) and checks output size limits (`checkStringLength`, `checkArrayLength`, `checkObjectEntries`) before allocating.

## Consequences

- `expression` remains pure Java with zero new dependencies (only `antlr4-runtime` on `runtimeClasspath`).
- All 82 standard functions have tested signature examples, generated documentation, and bounded CPU/memory behavior.
