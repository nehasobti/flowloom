package io.flowloom.expression;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class EvaluatorOperatorTest {

  private static EvaluationContext sampleContext() {
    Map<String, Object> json = new LinkedHashMap<>();
    json.put("num", 4);
    json.put("zero", 0);
    json.put("str", "hi");
    json.put("bool", true);
    json.put("nil", null);
    json.put("arr", List.of(1, 2));
    json.put("obj", Map.of("a", 1));
    return EvaluationContext.builder().json(json).build();
  }

  private static EvalResult eval(String expr, EvaluationContext ctx) {
    ParseResult<Expr> parsed = ExpressionParser.parse(expr);
    assertTrue(parsed.isOk(), () -> "Parse failed for '" + expr + "': " + parsed.errors());
    return Evaluator.evaluate(parsed.value(), expr, ctx);
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = ';',
      quoteCharacter = '#',
      value = {
        "2 + 3 ; 5",
        "0.1 + 0.2 ; 0.3",
        "'a' + 'b' ; ab",
        "'v=' + 6.0 ; v=6",
        "6.0 + '!' ; 6!",
        "'ok=' + true ; ok=true",
        "'x' + null ; x",
        "null + 'x' ; x"
      })
  void additionAndConcatenationTable(String expr, String expected) {
    EvalResult res = eval(expr, sampleContext());
    assertTrue(res.isOk(), () -> "Expected ok for '" + expr + "' got " + res.error());
    Object val = res.value();
    String rendered = val instanceof BigDecimal bd ? bd.toPlainString() : String.valueOf(val);
    assertEquals(expected, rendered);
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = ';',
      quoteCharacter = '#',
      value = {
        "'a' + $json.arr ; TYPE_ERROR",
        "'a' + $json.obj ; TYPE_ERROR",
        "$json.arr + 'a' ; TYPE_ERROR",
        "true + 1 ; TYPE_ERROR",
        "1 + $json.nil ; NULL_VALUE",
        "$json.nil + 1 ; NULL_VALUE"
      })
  void additionErrorTable(String expr, EvaluationErrorCode expected) {
    EvalResult res = eval(expr, sampleContext());
    assertFalse(res.isOk());
    assertEquals(expected, res.error().code());
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = ';',
      value = {
        "10 - 4 ; 6",
        "2 * 3 ; 6",
        "1.5 * 2 ; 3",
        "10 / 4 ; 2.5",
        "10 % 3 ; 1",
        "-5 ; -5",
        "-(-5) ; 5"
      })
  void arithmeticSuccessTable(String expr, String expected) {
    EvalResult res = eval(expr, sampleContext());
    assertTrue(res.isOk(), () -> "Expected ok for '" + expr + "' got " + res.error());
    assertEquals(expected, ((BigDecimal) res.value()).toPlainString());
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = ';',
      quoteCharacter = '#',
      value = {
        "10 / 0 ; DIVISION_BY_ZERO",
        "10 % 0 ; DIVISION_BY_ZERO",
        "1e308 * 10 ; NUMBER_OVERFLOW",
        "1e308 + 1e308 ; NUMBER_OVERFLOW",
        "1 - 'a' ; TYPE_ERROR",
        "'a' * 2 ; TYPE_ERROR",
        "true / 2 ; TYPE_ERROR",
        "1 % false ; TYPE_ERROR",
        "-'a' ; TYPE_ERROR",
        "-$json.nil ; NULL_VALUE",
        "1 - $json.nil ; NULL_VALUE",
        "$json.nil * 2 ; NULL_VALUE"
      })
  void arithmeticErrorTable(String expr, EvaluationErrorCode expected) {
    EvalResult res = eval(expr, sampleContext());
    assertFalse(res.isOk());
    assertEquals(expected, res.error().code());
  }

  @Test
  void decimal128ExactnessAndPrecision() {
    EvalResult sum = eval("0.1 + 0.2 == 0.3", sampleContext());
    assertTrue(sum.isOk());
    assertEquals(Boolean.TRUE, sum.value());

    EvalResult div = eval("10 / 3", sampleContext());
    assertTrue(div.isOk());
    BigDecimal third = (BigDecimal) div.value();
    assertEquals(34, third.precision());
    assertTrue(third.toPlainString().startsWith("3.333333333333333333333333333333333"));

    EvalResult six = eval("2.0 * 3.0", sampleContext());
    assertTrue(six.isOk());
    assertEquals("6", six.value().toString());
    assertEquals(0, ((BigDecimal) six.value()).scale());
  }

  @Test
  void exactRemainderOnHugeOperandsAndUnderflowToZero() {
    assertEquals(BigDecimal.ONE, eval("1e300 % 7", sampleContext()).value());
    assertEquals(BigDecimal.valueOf(-1), eval("-1e300 % 7", sampleContext()).value());
    assertEquals(BigDecimal.ZERO, eval("1e300 % 1e-300", sampleContext()).value());
    assertEquals(BigDecimal.valueOf(7), eval("7 % 1e300", sampleContext()).value());
    assertEquals(BigDecimal.ONE, eval("1e308 % 3", sampleContext()).value());

    // Underflow to zero for |x| < 1e-308; 1e-308 itself is preserved
    assertEquals(BigDecimal.ZERO, eval("1e-300 * 1e-300", sampleContext()).value());
    assertEquals(new BigDecimal("1e-308"), eval("1e-308", sampleContext()).value());

    // Rendered text length of any bounded number is at most 350 chars
    for (String expr : List.of("1e308", "-1e-308", "10 / 3")) {
      BigDecimal val = (BigDecimal) eval(expr, sampleContext()).value();
      assertTrue(
          val.toPlainString().length() <= 350,
          () -> "Expected <= 350 chars for " + expr + " got " + val.toPlainString().length());
    }
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = ';',
      quoteCharacter = '#',
      value = {
        "1 < 2 ; true",
        "2 < 2 ; false",
        "2 <= 2 ; true",
        "3 > 2 ; true",
        "2 >= 3 ; false",
        "'a' < 'b' ; true",
        "'b' > 'a' ; true",
        "'a' <= 'a' ; true",
        "'ab' >= 'aa' ; true"
      })
  void comparisonSuccessTable(String expr, boolean expected) {
    EvalResult res = eval(expr, sampleContext());
    assertTrue(res.isOk());
    assertEquals(expected, res.value());
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = ';',
      value = {
        "1 < '2' ; TYPE_ERROR",
        "true < false ; TYPE_ERROR",
        "$json.arr < $json.arr ; TYPE_ERROR",
        "1 < $json.nil ; NULL_VALUE",
        "$json.nil >= 1 ; NULL_VALUE"
      })
  void comparisonErrorTable(String expr, EvaluationErrorCode expected) {
    EvalResult res = eval(expr, sampleContext());
    assertFalse(res.isOk());
    assertEquals(expected, res.error().code());
  }

  @Test
  void stringComparisonUsesCodePointOrder() {
    // U+E000 (BMP, 0xE000) < U+1F600 (emoji, 0x1F600) in code point order,
    // whereas in UTF-16 code units 0xE000 > 0xD83D (high surrogate).
    EvalResult res = eval("\"\\ue000\" < \"\uD83D\uDE00\"", sampleContext());
    assertTrue(res.isOk());
    assertEquals(Boolean.TRUE, res.value());
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = ';',
      value = {
        "1 == 1.0 ; true",
        "1 != 1.0 ; false",
        "1 == '1' ; false",
        "null == null ; true",
        "null == false ; false",
        "true == true ; true",
        "[1, 2.0] == [1.0, 2] ; true",
        "[1, 2] == [1, 3] ; false",
        "{a: 1, b: [2]} == {b: [2.0], a: 1.0} ; true",
        "{a: 1} == {a: 1, b: 2} ; false"
      })
  void structuralEqualityTable(String expr, boolean expected) {
    EvalResult res = eval(expr, sampleContext());
    assertTrue(res.isOk());
    assertEquals(expected, res.value());
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = ';',
      quoteCharacter = '#',
      value = {
        "!false ; true",
        "!null ; true",
        "!0 ; true",
        "!'' ; true",
        "!1 ; false",
        "!'a' ; false",
        "![] ; false",
        "!{} ; false",
        "false && (1 / 0 == 1) ; false",
        "true || (1 / 0 == 1) ; true",
        "1 && 'yes' ; true",
        "0 || '' ; false",
        "0 || 'fallback' ; true",
        "null ?? 'def' ; def",
        "false ?? 'def' ; false",
        "0 ?? 99 ; 0",
        "'' ?? 'def' ; ''",
        "1 ?? (1 / 0) ; 1",
        "true ? 10 : (1 / 0) ; 10",
        "0 ? (1 / 0) : 20 ; 20"
      })
  void truthinessShortCircuitAndTernaryTable(String expr, String expected) {
    EvalResult res = eval(expr, sampleContext());
    assertTrue(res.isOk(), () -> "Expected ok for '" + expr + "' got " + res.error());
    Object val = res.value();
    String actual = val instanceof BigDecimal bd ? bd.toPlainString() : String.valueOf(val);
    if ("''".equals(expected)) {
      assertEquals("", actual);
    } else {
      assertEquals(expected, actual);
    }
  }
}
