package io.flowloom.expression;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class EvaluatorFeaturesAndLimitsTest {

  private static EvalResult eval(String expr, EvaluationContext ctx) {
    ParseResult<Expr> parsed = ExpressionParser.parse(expr);
    assertTrue(parsed.isOk(), () -> "Parse failed: " + parsed.errors());
    return Evaluator.evaluate(parsed.value(), expr, ctx);
  }

  private static EvalResult render(String template, EvaluationContext ctx) {
    ParseResult<Template> parsed = TemplateParser.parse(template);
    assertTrue(parsed.isOk(), () -> "Parse failed: " + parsed.errors());
    return Evaluator.render(parsed.value(), ctx);
  }

  @Test
  void nullErrorsQuoteSubExpressionAndOptionalChainingShortCircuits() {
    Map<String, Object> json = new LinkedHashMap<>();
    json.put("customer", null);
    json.put("empty", Map.of());
    EvaluationContext ctx = EvaluationContext.builder().json(json).build();

    // Direct member access on null
    EvalResult res = eval("$json.customer.name", ctx);
    assertFalse(res.isOk());
    assertEquals(EvaluationErrorCode.NULL_VALUE, res.error().code());
    assertEquals(
        "Cannot read 'name' because $json.customer is null. Use ?. or ??", res.error().message());
    assertEquals(new Span(0, 19, 1, 1), res.error().span());

    // JS optional-chaining short-circuit: $json.customer?.address.city -> null
    EvalResult chain = eval("$json.customer?.address.city[0]", ctx);
    assertTrue(chain.isOk(), () -> "Unexpected error: " + chain.error());
    assertNull(chain.value());

    // When target is non-null object whose field is null, subsequent non-null-safe .city fails
    EvalResult afterNonNull = eval("$json.empty?.address.city", ctx);
    assertFalse(afterNonNull.isOk());
    assertEquals(EvaluationErrorCode.NULL_VALUE, afterNonNull.error().code());
    assertTrue(afterNonNull.error().message().contains("$json.empty?.address"));

    // Missing key on object returns null, ?? supplies default
    EvalResult def = eval("$json.empty.missing ?? 'fallback'", ctx);
    assertTrue(def.isOk());
    assertEquals("fallback", def.value());

    // Member on non-object -> TYPE_ERROR
    EvalResult badMember = eval("'hello'.length", ctx);
    assertFalse(badMember.isOk());
    assertEquals(EvaluationErrorCode.TYPE_ERROR, badMember.error().code());
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = ';',
      value = {
        "$json.arr[0] ; 10",
        "$json.arr[2] ; 30",
        "$json.arr[-1] ; 30",
        "$json.arr[-3] ; 10",
        "$json.arr[5] ; null",
        "$json.arr[-5] ; null",
        "$json.obj['k'] ; v",
        "$json.obj['missing'] ; null",
        "$json.str[0] ; a",
        "$json.str[1] ; \uD83D\uDE00",
        "$json.str[-1] ; b",
        "$json.str[9] ; null",
        "$json.str[1:3] ; \uD83D\uDE00b",
        "$json.str[-2:] ; \uD83D\uDE00b",
        "$json.str[:2] ; a\uD83D\uDE00",
        "$json.str[5:10] ; ''",
        "$json.str[2:1] ; ''"
      })
  void indexingAndStringSlicingWithEmoji(String expr, String expected) {
    Map<String, Object> json =
        Map.of(
            "arr", List.of(10, 20, 30),
            "obj", Map.of("k", "v"),
            "str", "a\uD83D\uDE00b");
    EvalResult res = eval(expr, EvaluationContext.builder().json(json).build());
    assertTrue(res.isOk(), () -> "Error: " + res.error());
    Object val = res.value();
    if ("null".equals(expected)) {
      assertNull(val);
    } else if ("''".equals(expected)) {
      assertEquals("", val);
    } else {
      assertEquals(expected, val instanceof BigDecimal bd ? bd.toPlainString() : val.toString());
    }
  }

  @Test
  void arraySlicingAndIndexErrors() {
    Map<String, Object> json = Map.of("arr", List.of(1, 2, 3, 4));
    EvaluationContext ctx = EvaluationContext.builder().json(json).build();

    assertEquals(
        List.of(BigDecimal.valueOf(2), BigDecimal.valueOf(3)), eval("$json.arr[1:3]", ctx).value());
    assertEquals(
        List.of(BigDecimal.valueOf(3), BigDecimal.valueOf(4)), eval("$json.arr[-2:]", ctx).value());
    assertEquals(List.of(), eval("$json.arr[3:1]", ctx).value());
    assertEquals(List.of(), eval("$json.arr[10:20]", ctx).value());

    // Fractional index -> TYPE_ERROR
    EvalResult frac = eval("$json.arr[1.5]", ctx);
    assertFalse(frac.isOk());
    assertEquals(EvaluationErrorCode.TYPE_ERROR, frac.error().code());

    // Non-string key on object -> TYPE_ERROR
    EvalResult badObjKey = eval("{a: 1}[0]", ctx);
    assertFalse(badObjKey.isOk());
    assertEquals(EvaluationErrorCode.TYPE_ERROR, badObjKey.error().code());
  }

  @Test
  void lazyNormalizationOnlyFailsWhenInvalidFieldIsRead() {
    Map<String, Object> json = new LinkedHashMap<>();
    json.put("i", 7);
    json.put("l", 9_000_000_000L);
    json.put("bi", BigInteger.valueOf(42));
    json.put("d", 1.5d);
    json.put("f", 2.5f);
    json.put("nan", Double.NaN);
    json.put("inf", Double.POSITIVE_INFINITY);
    json.put("badObj", new Object());
    EvaluationContext ctx = EvaluationContext.builder().json(json).build();

    // Reading valid fields succeeds even though sibling fields contain NaN/Infinity/Object
    assertEquals(BigDecimal.valueOf(7), eval("$json.i", ctx).value());
    assertEquals(BigDecimal.valueOf(9_000_000_000L), eval("$json.l", ctx).value());
    assertEquals(BigDecimal.valueOf(42), eval("$json.bi", ctx).value());
    assertEquals(new BigDecimal("1.5"), eval("$json.d", ctx).value());
    assertEquals(new BigDecimal("2.5"), eval("$json.f", ctx).value());

    // Reading invalid fields fails with INVALID_INPUT
    assertEquals(EvaluationErrorCode.INVALID_INPUT, eval("$json.nan", ctx).error().code());
    assertEquals(EvaluationErrorCode.INVALID_INPUT, eval("$json.inf", ctx).error().code());
    assertEquals(EvaluationErrorCode.INVALID_INPUT, eval("$json.badObj", ctx).error().code());
  }

  @Test
  void lambdasClosuresAndFunctionRegistryChecks() {
    FunctionRegistry registry = testFunctions();
    EvaluationContext ctx =
        EvaluationContext.builder()
            .json(Map.of("matrix", List.of(List.of(1, 2, 3), List.of(4, 5)), "factor", 10))
            .functions(registry)
            .build();

    // Nested map + filter with closure over outer lambda parameter and $json
    EvalResult res =
        eval(
            "map($json.matrix, row => map(filter(row, n => n > 1), n => n * $json.factor + len(row)))",
            ctx);
    assertTrue(res.isOk(), () -> "Error: " + res.error());
    assertEquals(
        List.of(
            List.of(BigDecimal.valueOf(23), BigDecimal.valueOf(33)),
            List.of(BigDecimal.valueOf(42), BigDecimal.valueOf(52))),
        res.value());

    // Unknown function
    assertEquals(EvaluationErrorCode.UNKNOWN_FUNCTION, eval("nope(1)", ctx).error().code());

    // Wrong arity
    assertEquals(EvaluationErrorCode.WRONG_ARGUMENTS, eval("len()", ctx).error().code());

    // Lambda in non-lambda slot / non-lambda in lambda slot
    assertEquals(EvaluationErrorCode.WRONG_ARGUMENTS, eval("len(x => x)", ctx).error().code());
    assertEquals(
        EvaluationErrorCode.WRONG_ARGUMENTS, eval("map($json.matrix, 1)", ctx).error().code());

    // Function throwing unexpected exception -> FUNCTION_ERROR without leaking internal text
    EvalResult boom = eval("explode()", ctx);
    assertFalse(boom.isOk());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, boom.error().code());
    assertEquals("Function 'explode' failed unexpectedly", boom.error().message());
    assertFalse(boom.error().message().contains("secret-internal-detail"));

    // Function throwing FunctionException -> FUNCTION_ERROR with user-facing message
    EvalResult userErr = eval("userFail()", ctx);
    assertFalse(userErr.isOk());
    assertEquals(EvaluationErrorCode.FUNCTION_ERROR, userErr.error().code());
    assertEquals("Function 'userFail' failed: Invalid date format", userErr.error().message());

    // Duplicate function name in registry -> IllegalArgumentException
    assertThrows(
        IllegalArgumentException.class, () -> FunctionRegistry.of(List.of(lenFn(), lenFn())));
  }

  @Test
  void stepStringAndSizeLimitsEnforcedWithoutAllocatingOrThrowing() {
    EvaluationLimits tightLimits = new EvaluationLimits(500, 1_000, 50, 10);
    EvaluationContext ctx =
        EvaluationContext.builder().limits(tightLimits).functions(testFunctions()).build();

    // Looping lambda calls hits STEP_LIMIT
    EvalResult stepRes = eval("spin(1000, i => i + 1)", ctx);
    assertFalse(stepRes.isOk());
    assertEquals(EvaluationErrorCode.STEP_LIMIT, stepRes.error().code());

    // Repeated string doubling hits STRING_TOO_LONG before allocating
    EvalResult strRes = eval("doubleStr('abcdefghij', 30)", ctx);
    assertFalse(strRes.isOk());
    assertEquals(EvaluationErrorCode.STRING_TOO_LONG, strRes.error().code());

    // Large array hits VALUE_TOO_LARGE
    EvalResult arrRes = eval("range(100)", ctx);
    assertFalse(arrRes.isOk());
    assertEquals(EvaluationErrorCode.VALUE_TOO_LARGE, arrRes.error().code());

    // Object literal exceeding maxObjectEntries hits VALUE_TOO_LARGE
    EvalResult objRes = eval("{a:1,b:2,c:3,d:4,e:5,f:6,g:7,h:8,i:9,j:10,k:11}", ctx);
    assertFalse(objRes.isOk());
    assertEquals(EvaluationErrorCode.VALUE_TOO_LARGE, objRes.error().code());
  }

  @Test
  void templateRenderSingleVsMixedAndCompactJsonEscaping() {
    Map<String, Object> obj = new LinkedHashMap<>();
    obj.put("name", "A\"B\\C\n\t\u0001");
    obj.put("count", 6.0);
    obj.put("ok", true);
    obj.put("empty", null);

    EvaluationContext ctx =
        EvaluationContext.builder().json(Map.of("obj", obj, "score", 2, "nil", "x")).build();

    // Single expression keeps raw BigDecimal type
    EvalResult single = render("  {{ $json.score * 3 }}  ", ctx);
    assertTrue(single.isOk());
    assertEquals(BigDecimal.valueOf(6), single.value());

    // Mixed template renders text + plain numbers + compact JSON + empty string for null
    EvalResult mixed =
        render("Val={{ $json.score * 3 }}, Nil={{ $json.missing }}, Obj={{ $json.obj }}", ctx);
    assertTrue(mixed.isOk(), () -> "Error: " + mixed.error());
    assertEquals(
        "Val=6, Nil=, Obj={\"name\":\"A\\\"B\\\\C\\n\\t\\u0001\",\"count\":6,\"ok\":true,\"empty\":null}",
        mixed.value());
  }

  @Test
  void internalErrorSafetyNetAndTruncatedMessages() {
    // Forced internal RuntimeException inside a custom List -> INTERNAL_ERROR without throwing
    List<Object> brokenList =
        new java.util.AbstractList<>() {
          @Override
          public Object get(int index) {
            throw new IllegalStateException("secret-internal-boom");
          }

          @Override
          public int size() {
            return 1;
          }
        };
    EvaluationContext brokenCtx =
        EvaluationContext.builder().json(Map.of("items", brokenList)).build();
    EvalResult internal = eval("$json.items[0]", brokenCtx);
    assertFalse(internal.isOk());
    assertEquals(EvaluationErrorCode.INTERNAL_ERROR, internal.error().code());
    assertEquals("Expression could not be evaluated", internal.error().message());
    assertFalse(internal.error().message().contains("secret-internal-boom"));

    // Same safety net in Template render
    EvalResult internalRender = render("Val={{ $json.items[0] }}", brokenCtx);
    assertFalse(internalRender.isOk());
    assertEquals(EvaluationErrorCode.INTERNAL_ERROR, internalRender.error().code());
    assertEquals("Expression could not be evaluated", internalRender.error().message());

    // Long numeric index message is truncated (<= 200 chars)
    EvaluationContext ctx =
        EvaluationContext.builder().json(Map.of("items", List.of(1, 2, 3))).build();
    EvalResult hugeIndex = eval("$json.items[1e300]", ctx);
    assertFalse(hugeIndex.isOk());
    assertEquals(EvaluationErrorCode.TYPE_ERROR, hugeIndex.error().code());
    assertTrue(
        hugeIndex.error().message().length() <= 200,
        () -> "Message too long: " + hugeIndex.error().message().length());
    assertTrue(hugeIndex.error().message().contains("\u2026"));

    // Concat error on a 10,000-element array has a short message
    List<Object> bigArr = java.util.Collections.nCopies(10_000, 1);
    EvaluationContext bigCtx = EvaluationContext.builder().json(Map.of("big", bigArr)).build();
    EvalResult concatBig = eval("'prefix' + $json.big", bigCtx);
    assertFalse(concatBig.isOk());
    assertEquals(EvaluationErrorCode.TYPE_ERROR, concatBig.error().code());
    assertTrue(concatBig.error().message().length() <= 200);
  }

  @Test
  void exactStepCountsPinLambdaSliceAndRenderCharges() {
    List<Object> ten = List.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);

    // 1. map over 10 items: 1 (Call) + 2 ($json.items) + 10 * (1 fn + 1 lambda + 3 body) = 53
    ParseResult<Expr> mapAst = ExpressionParser.parse("map($json.items, x => x + 1)");
    assertTrue(mapAst.isOk());
    int mapExact = 53;
    assertTrue(
        Evaluator.evaluate(
                mapAst.value(),
                EvaluationContext.builder()
                    .json(Map.of("items", ten))
                    .functions(testFunctions())
                    .limits(new EvaluationLimits(mapExact, 1_000_000, 100_000, 10_000))
                    .build())
            .isOk());
    EvalResult mapShort =
        Evaluator.evaluate(
            mapAst.value(),
            EvaluationContext.builder()
                .json(Map.of("items", ten))
                .functions(testFunctions())
                .limits(new EvaluationLimits(mapExact - 1, 1_000_000, 100_000, 10_000))
                .build());
    assertFalse(mapShort.isOk());
    assertEquals(EvaluationErrorCode.STEP_LIMIT, mapShort.error().code());

    // 2. slice of 10 items: 1 (Slice) + 1 ($json) + 1 (.items) + 1 (0) + 1 (10) + 10 elements = 15
    ParseResult<Expr> sliceAst = ExpressionParser.parse("$json.items[0:10]");
    assertTrue(sliceAst.isOk());
    int sliceExact = 15;
    assertTrue(
        Evaluator.evaluate(
                sliceAst.value(),
                EvaluationContext.builder()
                    .json(Map.of("items", ten))
                    .limits(new EvaluationLimits(sliceExact, 1_000_000, 100_000, 10_000))
                    .build())
            .isOk());
    EvalResult sliceShort =
        Evaluator.evaluate(
            sliceAst.value(),
            EvaluationContext.builder()
                .json(Map.of("items", ten))
                .limits(new EvaluationLimits(sliceExact - 1, 1_000_000, 100_000, 10_000))
                .build());
    assertFalse(sliceShort.isOk());
    assertEquals(EvaluationErrorCode.STEP_LIMIT, sliceShort.error().code());

    // 3. template render of 5-element array: 2 ($json.arr) + 1 (list) + 5 (elements) = 8
    ParseResult<Template> tpl = TemplateParser.parse("Out={{ $json.arr }}");
    assertTrue(tpl.isOk());
    int renderExact = 8;
    assertTrue(
        Evaluator.render(
                tpl.value(),
                EvaluationContext.builder()
                    .json(Map.of("arr", List.of(1, 2, 3, 4, 5)))
                    .limits(new EvaluationLimits(renderExact, 1_000_000, 100_000, 10_000))
                    .build())
            .isOk());
    EvalResult renderShort =
        Evaluator.render(
            tpl.value(),
            EvaluationContext.builder()
                .json(Map.of("arr", List.of(1, 2, 3, 4, 5)))
                .limits(new EvaluationLimits(renderExact - 1, 1_000_000, 100_000, 10_000))
                .build());
    assertFalse(renderShort.isOk());
    assertEquals(EvaluationErrorCode.STEP_LIMIT, renderShort.error().code());
  }

  private static FunctionRegistry testFunctions() {
    return FunctionRegistry.of(
        List.of(
            mapFn(),
            filterFn(),
            lenFn(),
            spinFn(),
            doubleStrFn(),
            rangeFn(),
            explodeFn(),
            userFailFn()));
  }

  private static ExpressionFunction simpleFn(
      FunctionSignature sig,
      java.util.function.BiFunction<List<Object>, CallContext, Object> impl) {
    return new ExpressionFunction() {
      @Override
      public FunctionSignature signature() {
        return sig;
      }

      @Override
      public Object call(List<Object> args, CallContext ctx) {
        return impl.apply(args, ctx);
      }
    };
  }

  private static ExpressionFunction mapFn() {
    return simpleFn(
        new FunctionSignature(
            "map",
            FunctionCategory.ARRAY,
            List.of(ParamSpec.required("items", ValueType.ARRAY), ParamSpec.lambda("fn", 2)),
            java.util.Set.of(ValueType.ARRAY),
            "test map",
            "map([1], x => x)",
            "[1]"),
        (args, ctx) -> {
          List<?> input = (List<?>) args.get(0);
          LambdaValue fn = (LambdaValue) args.get(1);
          ctx.checkArrayLength(input.size());
          List<Object> out = new ArrayList<>(input.size());
          for (int i = 0; i < input.size(); i++) {
            ctx.chargeSteps(1);
            out.add(fn.apply(input.get(i), BigDecimal.valueOf(i)));
          }
          return out;
        });
  }

  private static ExpressionFunction filterFn() {
    return simpleFn(
        new FunctionSignature(
            "filter",
            FunctionCategory.ARRAY,
            List.of(ParamSpec.required("items", ValueType.ARRAY), ParamSpec.lambda("pred", 1)),
            java.util.Set.of(ValueType.ARRAY),
            "test filter",
            "filter([1], x => true)",
            "[1]"),
        (args, ctx) -> {
          List<?> input = (List<?>) args.get(0);
          LambdaValue pred = (LambdaValue) args.get(1);
          List<Object> out = new ArrayList<>();
          for (Object item : input) {
            ctx.chargeSteps(1);
            Object keep = pred.apply(item);
            if (Boolean.TRUE.equals(keep)) {
              ctx.checkArrayLength(out.size() + 1);
              out.add(item);
            }
          }
          return out;
        });
  }

  private static ExpressionFunction lenFn() {
    return simpleFn(
        new FunctionSignature(
            "len",
            FunctionCategory.UTIL,
            List.of(ParamSpec.required("value", ValueType.ARRAY, ValueType.STRING)),
            java.util.Set.of(ValueType.NUMBER),
            "test len",
            "len([1])",
            "1"),
        (args, ctx) -> {
          Object v = args.getFirst();
          if (v instanceof List<?> l) {
            return BigDecimal.valueOf(l.size());
          }
          if (v instanceof String s) {
            return BigDecimal.valueOf(s.codePointCount(0, s.length()));
          }
          throw new IllegalArgumentException("Expected array or string");
        });
  }

  private static ExpressionFunction spinFn() {
    return simpleFn(
        new FunctionSignature(
            "spin",
            FunctionCategory.UTIL,
            List.of(ParamSpec.required("n", ValueType.NUMBER), ParamSpec.lambda("fn", 1)),
            java.util.Set.of(ValueType.ANY),
            "test spin",
            "spin(1, i => i)",
            "0"),
        (args, ctx) -> {
          int count = ((BigDecimal) args.get(0)).intValue();
          LambdaValue fn = (LambdaValue) args.get(1);
          Object last = null;
          for (int i = 0; i < count; i++) {
            last = fn.apply(BigDecimal.valueOf(i));
          }
          return last;
        });
  }

  private static ExpressionFunction doubleStrFn() {
    return simpleFn(
        new FunctionSignature(
            "doubleStr",
            FunctionCategory.STRING,
            List.of(
                ParamSpec.required("text", ValueType.STRING),
                ParamSpec.required("times", ValueType.NUMBER)),
            java.util.Set.of(ValueType.STRING),
            "test doubleStr",
            "doubleStr('a', 1)",
            "\"aa\""),
        (args, ctx) -> {
          String s = (String) args.get(0);
          int times = ((BigDecimal) args.get(1)).intValue();
          for (int i = 0; i < times; i++) {
            ctx.chargeSteps(1);
            long nextLen = (long) s.length() * 2L;
            if (nextLen > Integer.MAX_VALUE) {
              ctx.checkStringLength(Integer.MAX_VALUE);
            }
            ctx.checkStringLength((int) nextLen);
            s = s + s;
          }
          return s;
        });
  }

  private static ExpressionFunction rangeFn() {
    return simpleFn(
        new FunctionSignature(
            "range",
            FunctionCategory.ARRAY,
            List.of(ParamSpec.required("n", ValueType.NUMBER)),
            java.util.Set.of(ValueType.ARRAY),
            "test range",
            "range(1)",
            "[0]"),
        (args, ctx) -> {
          int n = ((BigDecimal) args.get(0)).intValue();
          ctx.checkArrayLength(n);
          List<Object> out = new ArrayList<>(n);
          for (int i = 0; i < n; i++) {
            ctx.chargeSteps(1);
            out.add(BigDecimal.valueOf(i));
          }
          return out;
        });
  }

  private static ExpressionFunction explodeFn() {
    return simpleFn(
        new FunctionSignature(
            "explode",
            FunctionCategory.UTIL,
            List.of(),
            java.util.Set.of(ValueType.ANY),
            "test explode",
            "explode()",
            "null"),
        (args, ctx) -> {
          throw new IllegalStateException("secret-internal-detail");
        });
  }

  private static ExpressionFunction userFailFn() {
    return simpleFn(
        new FunctionSignature(
            "userFail",
            FunctionCategory.UTIL,
            List.of(),
            java.util.Set.of(ValueType.ANY),
            "test userFail",
            "userFail()",
            "null"),
        (args, ctx) -> {
          throw new FunctionException("Invalid date format");
        });
  }
}
