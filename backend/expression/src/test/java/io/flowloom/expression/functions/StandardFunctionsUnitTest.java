package io.flowloom.expression.functions;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.expression.EvalResult;
import io.flowloom.expression.EvaluationContext;
import io.flowloom.expression.EvaluationErrorCode;
import io.flowloom.expression.EvaluationLimits;
import io.flowloom.expression.Evaluator;
import io.flowloom.expression.Expr;
import io.flowloom.expression.ExpressionParser;
import io.flowloom.expression.ParseResult;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class StandardFunctionsUnitTest {

  private static final Clock FIXED_CLOCK =
      Clock.fixed(Instant.parse("2026-06-15T12:00:00.000Z"), ZoneOffset.UTC);

  private static EvalResult eval(String expr) {
    return eval(expr, Map.of(), EvaluationLimits.DEFAULT);
  }

  private static EvalResult eval(String expr, Map<String, Object> json) {
    return eval(expr, json, EvaluationLimits.DEFAULT);
  }

  private static EvalResult eval(String expr, Map<String, Object> json, EvaluationLimits limits) {
    ParseResult<Expr> parsed = ExpressionParser.parse(expr);
    assertTrue(parsed.isOk(), () -> "Parse failed for '" + expr + "': " + parsed.errors());
    EvaluationContext ctx =
        EvaluationContext.builder()
            .json(json)
            .clock(FIXED_CLOCK)
            .functions(StandardFunctions.registry())
            .limits(limits)
            .build();
    return Evaluator.evaluate(parsed.value(), expr, ctx);
  }

  @Test
  void stringFunctionsEdgeCasesAndWrongTypes() {
    // Wrong argument type message format
    EvalResult badUpper = eval("upper(null)");
    assertFalse(badUpper.isOk());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, badUpper.error().code());
    assertEquals(
        "Function 'upper' failed: upper: argument 1 (text) must be a string, got null",
        badUpper.error().message());

    // split("") into code points including emoji
    assertEquals(List.of("a", "\uD83D\uDE00", "b"), eval("split('a\uD83D\uDE00b', '')").value());
    assertEquals(List.of("a", "b", ""), eval("split('a,b,', ',')").value());

    // join with numbers, null, booleans
    assertEquals("1,,true", eval("join([1, null, true], ',')").value());

    // replace with empty find
    assertEquals("abc", eval("replace('abc', '', 'x')").value());

    // slug with accents and punctuation
    assertEquals(
        "cafe-creme-uber-99",
        eval("slug('  Caf\u00e9 Cr\u00e8me \u2014 \u00dcber!! 99  ')").value());

    // capitalize on empty string
    assertEquals("", eval("capitalize('')").value());

    // substring negative indices and emoji
    assertEquals("\uD83D\uDE00b", eval("substring('a\uD83D\uDE00b', -2)").value());
    assertEquals("", eval("substring('abc', 3, 1)").value());

    // padStart huge target length fails BEFORE allocating
    EvalResult hugePad = eval("padStart('a', 1000000000)");
    assertFalse(hugePad.isOk());
    assertEquals(EvaluationErrorCode.STRING_TOO_LONG, hugePad.error().code());

    // padStart invalid args
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("padStart('a', -1)").error().code());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("padStart('a', 5, '')").error().code());
  }

  @Test
  void regexSafetyReDoSFlagsAndGroups() {
    // ReDoS protection: (a+)+$ against "a" x 30 + "!" finishes quickly (< 500 ms);
    // OpenJDK 21 optimizes simple (a+)+$ so also test (.*a){20}$ which hits our 1M charAt budget.
    Map<String, Object> json = Map.of("evil", "a".repeat(30) + "!");
    long t0 = System.nanoTime();
    EvalResult classic = eval("regexMatch($json.evil, '(a+)+$')", json);
    long msClassic = (System.nanoTime() - t0) / 1_000_000L;
    assertTrue(msClassic < 500, () -> "(a+)+$ took too long: " + msClassic + " ms");
    if (!classic.isOk()) {
      assertEquals(EvaluationErrorCode.FUNCTION_ERROR, classic.error().code());
      assertTrue(classic.error().message().contains("Pattern is too complex for this text"));
    } else {
      assertEquals(Boolean.FALSE, classic.value());
    }

    long t1 = System.nanoTime();
    EvalResult redos = eval("regexMatch($json.evil, '(.*a){20}$')", json);
    long ms = (System.nanoTime() - t1) / 1_000_000L;
    assertFalse(redos.isOk());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, redos.error().code());
    assertTrue(redos.error().message().contains("Pattern is too complex for this text"));
    assertTrue(ms < 500, () -> "ReDoS abort took too long: " + ms + " ms");

    // Flags i, m, s
    assertEquals(Boolean.TRUE, eval("regexMatch('HELLO', 'hello', 'i')").value());
    assertEquals(Boolean.TRUE, eval("regexMatch('a\\nb', 'a.b', 's')").value());
    assertEquals(Boolean.TRUE, eval("regexMatch('a\\nfoo', '^foo', 'm')").value());
    assertEquals(
        EvaluationErrorCode.FUNCTION_ERROR, eval("regexMatch('a', 'a', 'x')").error().code());

    // Pattern too long (> 500) and invalid syntax
    assertEquals(
        EvaluationErrorCode.FUNCTION_ERROR,
        eval("regexMatch('a', $json.p)", Map.of("p", "a".repeat(501))).error().code());
    EvalResult badPat = eval("regexMatch('a', '[unclosed')");
    assertFalse(badPat.isOk());
    assertTrue(badPat.error().message().contains("Invalid pattern:"));

    // regexExtract null on no match, invalid group
    assertNull(eval("regexExtract('abc', '\\\\d+')").value());
    assertEquals(
        EvaluationErrorCode.FUNCTION_ERROR, eval("regexExtract('abc', '(a)', 2)").error().code());

    // regexReplace $$ literal and invalid group reference
    assertEquals("$100", eval("regexReplace('100', '(\\\\d+)', '$$$1')").value());
    assertEquals(
        EvaluationErrorCode.FUNCTION_ERROR,
        eval("regexReplace('100', '(\\\\d+)', '$2')").error().code());
    assertEquals(
        EvaluationErrorCode.FUNCTION_ERROR,
        eval("regexReplace('100', '(\\\\d+)', 'a$')").error().code());
  }

  @Test
  void numberFunctionsRoundingBoundsAndErrors() {
    // HALF_UP rounding on positive and negative halves
    assertEquals(BigDecimal.valueOf(3), eval("round(2.5)").value());
    assertEquals(BigDecimal.valueOf(-3), eval("round(-2.5)").value());
    assertEquals(new BigDecimal("130"), eval("round(125, -1)").value());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("round(1, 11)").error().code());

    // min / max on arrays and empty arrays
    assertEquals(BigDecimal.valueOf(1), eval("min([5, 1, 3])").value());
    assertEquals(BigDecimal.valueOf(5), eval("max([5, 1, 3])").value());
    assertNull(eval("min([])").value());
    assertNull(eval("max([])").value());
    assertNull(eval("avg([])").value());
    assertEquals(BigDecimal.ZERO, eval("sum([])").value());

    // clamp invalid range
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("clamp(5, 10, 2)").error().code());

    // pow positive, negative, zero, bounds
    assertEquals(new BigDecimal("0.25"), eval("pow(2, -2)").value());
    assertEquals(BigDecimal.ONE, eval("pow(5, 0)").value());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("pow(0, -1)").error().code());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("pow(2, 1001)").error().code());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("pow(10, 1000)").error().code());

    // sqrt negative -> error
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("sqrt(-1)").error().code());

    // toNumber valid and invalid
    assertEquals(BigDecimal.valueOf(7), eval("toNumber(7)").value());
    assertEquals(new BigDecimal("-3.5"), eval("toNumber('  -3.5  ')").value());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("toNumber('NaN')").error().code());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("toNumber('abc')").error().code());

    // formatNumber
    assertEquals("1,234.56", eval("formatNumber(1234.555, 2)").value());
    assertEquals("1,235", eval("formatNumber(1234.5)").value());
  }

  @Test
  void dateFunctionsDstTransitionsAndBounds() {
    // Fixed clock now() and today()
    assertEquals("2026-06-15T12:00:00.000Z", eval("now()").value());
    assertEquals("2026-06-15", eval("today('UTC')").value());

    // Europe/Berlin spring-forward DST: 2026-03-29 02:00 -> 03:00 (+01:00 -> +02:00)
    // addDays keeps wall-clock 01:30 across DST!
    assertEquals(
        "2026-03-29T01:30:00.000+01:00",
        eval("addDays('2026-03-28T01:30:00.000+01:00', 1, 'Europe/Berlin')").value());
    assertEquals(
        "2026-03-30T01:30:00.000+02:00",
        eval("addDays('2026-03-28T01:30:00.000+01:00', 2, 'Europe/Berlin')").value());
    // addHours adds 3 elapsed hours: 01:30+01:00 + 3h = 05:30+02:00
    assertEquals(
        "2026-03-29T05:30:00.000+02:00",
        eval("addHours('2026-03-29T01:30:00.000+01:00', 3, 'Europe/Berlin')").value());

    // America/New_York spring-forward DST: 2026-03-08 02:00 -> 03:00 (-05:00 -> -04:00)
    assertEquals(
        "2026-03-09T09:00:00.000-04:00",
        eval("addDays('2026-03-07T09:00:00.000-05:00', 2, 'America/New_York')").value());
    assertEquals(
        "2026-03-08T04:30:00.000-04:00",
        eval("addHours('2026-03-08T01:30:00.000-05:00', 2, 'America/New_York')").value());

    // addMonths from Jan 31
    assertEquals(
        "2026-02-28T12:00:00.000Z", eval("addMonths('2026-01-31T12:00:00.000Z', 1)").value());

    // diff in months and negative diff
    assertEquals(
        BigDecimal.valueOf(3),
        eval("diff('2026-01-15T00:00:00.000Z', '2026-04-20T00:00:00.000Z', 'months')").value());
    assertEquals(
        BigDecimal.valueOf(-2),
        eval("diff('2026-06-15T00:00:00.000Z', '2026-06-13T00:00:00.000Z', 'days')").value());
    assertEquals(
        BigDecimal.valueOf(3600),
        eval("diff('2026-06-15T00:00:00.000Z', '2026-06-15T01:00:00.000Z', 'seconds')").value());

    // Invalid zone, year 10000, overly long pattern
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("today('Mars/Olympus')").error().code());
    assertEquals(
        EvaluationErrorCode.FUNCTION_ERROR,
        eval("addDays('9999-12-31T00:00:00.000Z', 1)").error().code());
    assertEquals(
        EvaluationErrorCode.FUNCTION_ERROR,
        eval("formatDate('2026-06-15T00:00:00.000Z', $json.p)", Map.of("p", "y".repeat(101)))
            .error()
            .code());
  }

  @Test
  void arrayObjectAndUtilEdgeCases() {
    // range limit checked before allocating
    assertEquals(EvaluationErrorCode.VALUE_TOO_LARGE, eval("range(0, 1000000)").error().code());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("range(0, 5, 0)").error().code());
    assertEquals(
        List.of(BigDecimal.valueOf(5), BigDecimal.valueOf(3), BigDecimal.valueOf(1)),
        eval("range(5, 0, -2)").value());

    // chunk invalid size
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("chunk([1, 2], 0)").error().code());

    // sort / sortBy mixed types rejected, desc works
    assertEquals(
        List.of(BigDecimal.valueOf(3), BigDecimal.valueOf(2), BigDecimal.valueOf(1)),
        eval("sort([2, 3, 1], 'desc')").value());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("sort([1, 'a'])").error().code());
    assertEquals(
        EvaluationErrorCode.FUNCTION_ERROR, eval("sort([1, 2], 'sideways')").error().code());

    // first/last on empty
    assertNull(eval("first([])").value());
    assertNull(eval("last([])").value());

    // get with valid, missing, and invalid paths
    assertEquals("fallback", eval("get({a: 1}, 'a.b[0]', 'fallback')").value());
    assertNull(eval("get({a: 1}, 'missing')").value());
    for (String badPath : List.of("", ".a", "a.", "a..b", "a[x]", "a[0", "a b")) {
      EvalResult r = eval("get({a: 1}, $json.p)", Map.of("p", badPath));
      assertFalse(r.isOk(), () -> "Expected invalid path error for '" + badPath + "'");
      assertEquals(EvaluationErrorCode.FUNCTION_ERROR, r.error().code());
    }

    // base64Decode invalid base64 and invalid UTF-8
    assertEquals(
        EvaluationErrorCode.FUNCTION_ERROR, eval("base64Decode('not!base64!')").error().code());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("base64Decode('/+8=')").error().code());

    // urlDecode invalid %
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("urlDecode('%ZZ')").error().code());

    // hash algorithms + unsupported
    assertEquals("5d41402abc4b2a76b9719d911017c592", eval("hash('hello', 'md5')").value());
    assertEquals("aaf4c61ddcc5e8a2dabede0f3b482cd9aea9434d", eval("hash('hello', 'sha1')").value());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, eval("hash('hello', 'crc32')").error().code());

    // Null-tolerant functions
    assertEquals("null", eval("type(null)").value());
    assertEquals("object", eval("type({})").value());
    assertEquals(Boolean.TRUE, eval("isEmpty(null)").value());
    assertEquals(Boolean.TRUE, eval("isEmpty('')").value());
    assertEquals(Boolean.TRUE, eval("isEmpty({})").value());
    assertEquals(Boolean.FALSE, eval("isEmpty(0)").value());
    assertEquals("", eval("toString(null)").value());

    // pretty toJson
    Map<String, Object> obj = new LinkedHashMap<>();
    obj.put("a", 1);
    assertEquals("{\n  \"a\": 1\n}", eval("toJson($json.o, true)", Map.of("o", obj)).value());
  }

  @Test
  void parseJsonRejectsHostileInputsFastWithPosition() {
    // 65-deep nesting
    String deep = "[".repeat(65) + "]".repeat(65);
    EvalResult deepRes = eval("parseJson($json.s)", Map.of("s", deep));
    assertFalse(deepRes.isOk());
    assertTrue(deepRes.error().message().contains("position"));

    // 1e999 number
    EvalResult hugeNum = eval("parseJson('1e999')");
    assertFalse(hugeNum.isOk());
    assertTrue(hugeNum.error().message().contains("position"));

    // Duplicate keys
    EvalResult dupKey = eval("parseJson('{\"a\":1,\"a\":2}')");
    assertFalse(dupKey.isOk());
    assertTrue(dupKey.error().message().contains("Duplicate key"));

    // Unterminated input & trailing garbage
    assertFalse(eval("parseJson('{\"a\": 1')").isOk());
    assertFalse(eval("parseJson('123 trailing')").isOk());

    // 1 MB string rejected by STRING_TOO_LONG under tight limit
    EvaluationLimits tight = new EvaluationLimits(100_000, 10_000, 100_000, 10_000);
    String bigJson = "\"" + "a".repeat(20_000) + "\"";
    EvalResult bigRes = eval("parseJson($json.s)", Map.of("s", bigJson), tight);
    assertFalse(bigRes.isOk());
    assertEquals(EvaluationErrorCode.STRING_TOO_LONG, bigRes.error().code());
  }

  @Test
  void regexStepChargingStopsRepeatedBacktrackingLoopsAndPinsExactStepCost() {
    // 1. Repeated regex backtracking loop hits STEP_LIMIT in under 2 seconds
    String loopExpr =
        "length(filter(range(0, 2000), i => regexMatch('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!', '(.*a){4}$')))";
    long t0 = System.nanoTime();
    EvalResult loopRes = eval(loopExpr);
    long ms = (System.nanoTime() - t0) / 1_000_000L;
    assertFalse(loopRes.isOk());
    assertEquals(EvaluationErrorCode.STEP_LIMIT, loopRes.error().code());
    assertTrue(ms < 2_000, () -> "Expected STEP_LIMIT in < 2s but took " + ms + " ms");

    // 2. Exact step count for one normal regexMatch on a 31-char string:
    // 1 (Call) + 1 (arg1) + 1 (arg2) + 1 (FnSupport) + 1 (ceil(charAccesses/1000)) = 5 steps.
    String normalExpr = "regexMatch('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!', 'b')";
    EvalResult okExact =
        eval(normalExpr, Map.of(), new EvaluationLimits(5, 1_000_000, 100_000, 10_000));
    assertTrue(okExact.isOk(), () -> "Expected ok at 5 steps, got " + okExact.error());
    assertEquals(Boolean.FALSE, okExact.value());

    EvalResult shortByOne =
        eval(normalExpr, Map.of(), new EvaluationLimits(4, 1_000_000, 100_000, 10_000));
    assertFalse(shortByOne.isOk());
    assertEquals(EvaluationErrorCode.STEP_LIMIT, shortByOne.error().code());
  }

  @Test
  void parseJsonRejectsLoneSurrogatesAndAcceptsValidSurrogatePair() {
    for (String bad : List.of("\"\\ud83d\"", "\"\\ude00\"", "\"\\ud83d\\u0041\"")) {
      EvalResult res = eval("parseJson($json.s)", Map.of("s", bad));
      assertFalse(res.isOk(), () -> "Expected error for " + bad);
      assertEquals(EvaluationErrorCode.FUNCTION_ERROR, res.error().code());
      assertTrue(
          res.error().message().contains("Invalid unicode escape at position 1"),
          () -> "Unexpected message: " + res.error().message());
    }
    EvalResult ok = eval("parseJson($json.s)", Map.of("s", "\"\\ud83d\\ude00\""));
    assertTrue(ok.isOk(), () -> "Expected emoji, got " + ok.error());
    assertEquals("\uD83D\uDE00", ok.value());
  }

  @Test
  void toJsonAndParseJsonEnforceExactDepth64LimitAndRejectSelfReferences() {
    // Self-referencing map -> FUNCTION_ERROR "nesting exceeds maximum depth", never
    // StackOverflowError
    Map<String, Object> selfMap = new LinkedHashMap<>();
    selfMap.put("self", selfMap);
    EvalResult mapRes = eval("toJson($json.m)", Map.of("m", selfMap));
    assertFalse(mapRes.isOk());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, mapRes.error().code());
    assertTrue(mapRes.error().message().contains("nesting exceeds maximum depth"));

    // Self-referencing list -> FUNCTION_ERROR "nesting exceeds maximum depth", never
    // StackOverflowError
    java.util.List<Object> selfList = new java.util.ArrayList<>();
    selfList.add(selfList);
    EvalResult listRes = eval("toJson($json.l)", Map.of("l", selfList));
    assertFalse(listRes.isOk());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, listRes.error().code());
    assertTrue(listRes.error().message().contains("nesting exceeds maximum depth"));

    // 65-deep nested list in toJson -> FUNCTION_ERROR
    Object nested65 = "leaf";
    for (int i = 0; i < 65; i++) {
      nested65 = List.of(nested65);
    }
    EvalResult deepToJson = eval("toJson($json.v)", Map.of("v", nested65));
    assertFalse(deepToJson.isOk());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, deepToJson.error().code());
    assertTrue(deepToJson.error().message().contains("nesting exceeds maximum depth"));

    // parseJson: exactly 64 deep accepted, 65 deep rejected
    EvalResult parse64 = eval("parseJson($json.s)", Map.of("s", "[".repeat(64) + "]".repeat(64)));
    assertTrue(parse64.isOk(), () -> "Expected 64-deep JSON to pass, got " + parse64.error());
    EvalResult parse65 = eval("parseJson($json.s)", Map.of("s", "[".repeat(65) + "]".repeat(65)));
    assertFalse(parse65.isOk());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, parse65.error().code());
    assertTrue(parse65.error().message().contains("nesting exceeds maximum depth"));
  }
}
