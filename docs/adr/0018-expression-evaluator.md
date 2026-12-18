# ADR 0018: Expression Evaluator and Resource Limits

## Status

Accepted

## Context

Phase 3 requires evaluating parsed Flowloom expressions and templates safely against workflow run payloads and node outputs without reflection, I/O, floating-point surprises, or denial-of-service risks from unbounded loops or memory allocation.

## Decision

1. **Value model and lazy normalization**
   - Runtime values are strictly `null`, `Boolean`, `BigDecimal` (all numbers), `String`, `List<Object>`, and `Map<String, Object>` (preserving insertion order).
   - Input payloads (`Integer`, `Long`, `Short`, `Byte`, `BigInteger`, `Double`, `Float`, `BigDecimal`) are normalized **lazily** when read rather than deep-copying whole run payloads. `Double` and `Float` convert via `BigDecimal.valueOf`, while `NaN`, `Infinity`, non-String map keys, and unsupported Java types fail with `INVALID_INPUT` only when accessed.
   - Output numbers strip trailing zeros and normalize negative scale to scale `0` (so `6.0` becomes `6`, `1.50` becomes `1.5`, and `100` stays `100` without scientific notation), matching Jackson's default plain-number JSON serialization in `JsonMapCodec`.

2. **Arithmetic and numeric precision**
   - Arithmetic (`+`, `-`, `*`, `/`, `%`, unary `-`) uses `MathContext.DECIMAL128` (34 significant digits, `HALF_EVEN`), guaranteeing exact decimal arithmetic (`0.1 + 0.2 == 0.3`).
   - Remainder (`%`) is computed with exact `BigDecimal.remainder(r)` (no `MathContext`, avoiding `ArithmeticException: Division impossible` when the integer quotient exceeds 34 digits such as `1e300 % 7`) and then rounded to `DECIMAL128`.
   - Division or remainder by zero returns `DIVISION_BY_ZERO`. Results exceeding `|x| > 1e308` return `NUMBER_OVERFLOW`, and non-zero results with `|x| < 1e-308` underflow to `0` so rendered numbers remain bounded (at most ~311 chars).

3. **String concatenation, comparisons, and equality**
   - `+` adds two numbers, or concatenates when either operand is a `String` (converting numbers via plain string, booleans to `"true"`/`"false"`, and `null` to `""`; arrays and objects fail with `TYPE_ERROR`).
   - `<`, `<=`, `>`, `>=` compare number-to-number or string-to-string by Unicode code point (not UTF-16 code units); mixed or other types fail with `TYPE_ERROR`.
   - `==` and `!=` perform deep structural equality without type coercion; numbers compare via `compareTo` (`1 == 1.0`).

4. **Truthiness, null handling, and optional chaining**
   - `false`, `null`, `0`, and `""` are falsy; all other values (including `[]` and `{}`) are truthy. `&&` and `||` short-circuit and return a `Boolean`; `??` short-circuits and returns the left operand unless it is `null`.
   - Any non-null-safe operator or member/index/slice access on `null` fails with `NULL_VALUE`, quoting the exact failing sub-expression from its UTF-16 `Span`.
   - Null-safe `?.` and `?.[ ]` implement JavaScript-style optional-chaining short-circuiting: if a null-safe link encounters `null`, the entire remaining postfix chain evaluates to `null`.

5. **Indexing and slicing**
   - `array[i]` supports negative indices from the end and returns `null` when out of range; non-integer indices fail with `TYPE_ERROR`. `object["key"]` looks up string keys (returning `null` when absent). `string[i]` indexes by Unicode code point.
   - Slices `[a:b]` on arrays and strings (by code point) follow Python clamping rules: negative bounds count from the end, out-of-range bounds clamp silently, and reversed ranges return an empty array or string.

6. **Functions, lambdas, error safety, and resource limits**
   - `EvaluationContext` carries immutable root bindings, a `java.time.Clock` (for future `now()`), an immutable `FunctionRegistry` (rejecting duplicate names), and `EvaluationLimits`.
   - `ExpressionFunction` declares arity and lambda argument positions; `Evaluator` validates both before calling. Functions throw `FunctionException(userMessage)` for intended user-facing failures (`"Function 'x' failed: <userMessage>"`); any other `RuntimeException` becomes `FUNCTION_ERROR` with `"Function 'x' failed unexpectedly"` and no internal exception text.
   - As a last-resort safety net, `Evaluator.evaluate` and `Evaluator.render` catch any unexpected `RuntimeException` and return `INTERNAL_ERROR` (`"Expression could not be evaluated"`) on the expression's span with no exception text.
   - Every quoted source slice or value preview in error messages is truncated to at most 100 characters plus `…` so huge numbers or arrays never bloat diagnostics.
   - `CallContext` exposes `chargeSteps(n)` and size-limit checks so functions pay proportionally to work done.
   - Default `EvaluationLimits`: `maxSteps = 100,000` (`STEP_LIMIT`), `maxStringLength = 1,000,000` (`STRING_TOO_LONG`, checked before allocating), `maxArrayLength = 100,000`, and `maxObjectEntries = 10,000` (`VALUE_TOO_LARGE`).

7. **Template rendering**
   - `Evaluator.render(Template, EvaluationContext)` returns the raw typed value when `Template.isSingleExpression()` is true.
   - Otherwise it renders a `String`: plain text segments plus expression values (strings as-is, numbers plain, booleans, `null` as `""`, and arrays/objects via a pure-Java compact JSON writer with step and string-length enforcement).

## Consequences

- `expression` remains pure Java with zero new dependencies and passes `HexagonalArchitectureTest`.
- Every evaluation error carries an exact UTF-16 `Span` and quotes the offending sub-expression for clear user diagnostics.
- Deterministic evaluation within strict step and memory bounds protects workers from runaway expressions.
