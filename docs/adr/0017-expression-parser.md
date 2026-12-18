# ADR 0017: Expression Grammar, Parser, and AST

## Status

Accepted

## Context

Phase 3 introduces Flowloom's safe expression language (`{{ expr }}` templates and bare expressions) for mapping data between workflow nodes. The parser must:

- Produce a pure-Java typed AST with exact UTF-16 source positions for editor diagnostics and type-checker errors.
- Share one grammar definition between the Java backend and the future Phase 4 TypeScript editor target.
- Never leak ANTLR types into the public API or the ANTLR tool jar onto consumers' `runtimeClasspath`.
- Never crash, throw, or hang on adversarial or malformed input.

## Decision

1. **ANTLR 4.13.2 with a single shared grammar**
   - `backend/expression` uses Gradle's built-in `antlr` plugin with `org.antlr:antlr4:4.13.2` for code generation and `org.antlr:antlr4-runtime:4.13.2` for runtime execution.
   - To prevent Gradle's `antlr` plugin from leaking the full ANTLR tool (`antlr4`, `ST4`, `icu4j`) to consumers, `api` is unlinked from `antlr` in `backend/expression/build.gradle.kts`, leaving only `org.antlr:antlr4-runtime:4.13.2` on `runtimeClasspath`.
   - One combined grammar file (`FlowloomExpression.g4`) is used with `-visitor -no-listener -package io.flowloom.expression.internal.grammar -Werror`. The only target-specific code in the grammar is the single lexer predicate on `QUESTION_DOT` (`{_input.LA(1) < '0' || _input.LA(1) > '9'}?`) so `a ?.5 : 1` splits into `?` and `.5` (reported as `INVALID_NUMBER` with `"Write 0.5 instead of .5"`) rather than null-safe access.
   - No `-Xlint` categories needed to be disabled: ANTLR 4.13.2's generated classes compile cleanly under `-Xlint:all -Werror`.

2. **Hand-written template scanner**
   - Templates (`Hi {{ $json.name }}!`, `\{{` escapes, stray `}}`, `}}` inside string literals) are scanned by `TemplateScanner` rather than ANTLR lexer modes, keeping the grammar focused on expressions and giving exact spans for `UNCLOSED_EXPRESSION` and `EMPTY_EXPRESSION`.
   - Outside string literals, `TemplateScanner` tracks nested `{ ... }` brace depth (`{` increments, `}` decrements when depth > 0) and closes an expression only on `}}` at brace depth 0, so nested object literals such as `{{ {a: {b: 1}} }}` and `{{ {a:1}}}` parse cleanly.
   - `Template.isSingleExpression()` detects a single `{{ expr }}` surrounded only by whitespace so the evaluator can later return the raw typed value instead of stringifying it.

3. **Pure-Java public API with UTF-16 spans**
   - Public types in `io.flowloom.expression` (`Expr`, `Template`, `Segment`, `Span`, `ParseResult`, `ExpressionError`, `ExpressionErrorCode`, `ExpressionParser`, `TemplateParser`, `AstPrinter`) expose zero ANTLR types; `HexagonalArchitectureTest` enforces that `org.antlr.*` imports are confined to `io.flowloom.expression.internal..`.
   - Every AST node and error carries a `Span(start, end, line, column)` in UTF-16 code units into the whole field text (1-based line and UTF-16 column, matching browser editors). ANTLR's code-point offsets are mapped to UTF-16 offsets via an $O(1)$ lookup table so emoji and other supplementary characters never skew spans.
   - ANTLR's default console error listeners are removed; syntax errors are translated into concise user-facing messages (never raw `"extraneous input ... expecting {...}"` token dumps).

4. **Lambda, identifier, and function-name rules**
   - Allowed roots are `$json`, `$node`, `$trigger`, `$run`, `$env`, and `$vars`; any other `$name` is `UNKNOWN_ROOT`.
   - Lambdas (`x => body`, `(x, i) => body`) are permitted only as direct arguments to a function call (`LAMBDA_NOT_ALLOWED` elsewhere).
   - Bare identifiers not in an active lambda parameter scope fail with `UNKNOWN_IDENTIFIER`.
   - Function names in `Call(name, args)` are not validated by the parser; they are checked by the type checker in Task 21.

5. **Safety limits, number bounds, and JaCoCo coverage gate**
   - Hard limits enforced before and during parsing: template max 10,000 chars, expression max 2,000 chars (`TOO_LONG`), max 100 expressions per template (`TOO_MANY_EXPRESSIONS`), max bracket nesting 64 checked before ANTLR runs, max AST depth 200 (`TOO_DEEP`), and at most 10 sorted errors per `ParseResult`. `parse` never throws.
   - `MAX_AST_DEPTH` (200) counts AST nodes only, not ANTLR parse-tree levels: grouping parentheses add 0 levels, and each AST node adds 1 level to its children. This allows up to 64 nested `(`, `f(`, `[`, `{a:`, or `f(x => ...)` constructs and long postfix chains (e.g. 150 member accesses) while rejecting 65 nested brackets or >200 chained binary operations.
   - Number literals are bounded before constructing `BigDecimal`: at most 34 significant digits (`"Number has too many digits"`), and either zero or `1e-308 <= |value| <= 1e308` (`"Number is too large"` / `"Number is too small"`). Checking exponent text before `new BigDecimal(...)` prevents memory/CPU exhaustion on literals like `1e999999999`.
   - `jacocoTestCoverageVerification` is wired into `check` with a minimum 85% line coverage gate, excluding generated ANTLR classes (`io/flowloom/expression/internal/grammar/**`).

## Consequences

- `expression` stays clean, pure Java on its public surface with only `antlr4-runtime` on `runtimeClasspath`.
- The same `.g4` grammar can generate the TypeScript parser in Phase 4 with minimal target adaptation (only the `QUESTION_DOT` lexer predicate).
- Adversarial, deeply nested, or malformed inputs fail fast with bounded, accurate UTF-16 spans and zero `System.err` noise.
