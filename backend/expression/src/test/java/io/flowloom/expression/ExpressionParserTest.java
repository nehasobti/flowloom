package io.flowloom.expression;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class ExpressionParserTest {

  @ParameterizedTest
  @CsvSource(
      delimiter = ';',
      value = {
        "1 + 2 * 3 ; (+ 1 (* 2 3))",
        "(1 + 2) * 3 ; (* (+ 1 2) 3)",
        "1 - 2 - 3 ; (- (- 1 2) 3)",
        "10 / 2 % 3 ; (% (/ 10 2) 3)",
        "1 + 2 < 3 * 4 ; (< (+ 1 2) (* 3 4))",
        "1 < 2 == true ; (== (< 1 2) true)",
        "1 <= 2 != 3 >= 4 ; (!= (<= 1 2) (>= 3 4))",
        "true && false || true ; (|| (&& true false) true)",
        "false || true && false ; (|| false (&& true false))",
        "null ?? false || true ; (?? null (|| false true))",
        "$json.a ?? $json.b ?? $json.c ; (?? (?? (. $json a) (. $json b)) (. $json c))",
        "$json.a ? 1 : $json.b ? 2 : 3 ; (? (. $json a) 1 (? (. $json b) 2 3))",
        "$json.a ? $json.b ?? 1 : 2 ; (? (. $json a) (?? (. $json b) 1) 2)",
        "-$json.a.b ; (- (. (. $json a) b))",
        "!$json.a?.b ; (! (?. (. $json a) b))",
        "--1 ; (- (- 1))",
        "!!true ; (! (! true))",
        "$json.a ? 0.5 : 1 ; (? (. $json a) 0.5 1)",
        "$json.a?.b ; (?. (. $json a) b)",
        "$json.a?.[0] ; (?.[] (. $json a) 0)",
        "$node.Lead.json.items[0]?.name ; (?. ([] (. (. (. $node Lead) json) items) 0) name)",
        "$json.list[1:3] ; ([:] (. $json list) 1 3)",
        "$json.list[1:] ; ([:] (. $json list) 1 _)",
        "$json.list[:3] ; ([:] (. $json list) _ 3)",
        "$json.list[:] ; ([:] (. $json list) _ _)",
        "$json.list?.[1:2] ; (?.[:] (. $json list) 1 2)",
        "$json.null ; (. $json null)",
        "$json.true ; (. $json true)",
        "$json.false ; (. $json false)"
      })
  void precedenceAssociativityAndPostfixChains(String input, String expected) {
    ParseResult<Expr> result = ExpressionParser.parse(input);
    assertTrue(result.isOk(), () -> "Expected ok for '" + input + "' but got " + result.errors());
    assertEquals(expected, AstPrinter.print(result.value()));
  }

  @Test
  void allLiteralsAndStringEscapes() {
    assertPrinted("123", "123");
    assertPrinted("1.5", "1.5");
    assertPrinted("1e3", "1000");
    assertPrinted("2.5E-3", "0.0025");
    assertPrinted("true", "true");
    assertPrinted("false", "false");
    assertPrinted("null", "null");
    assertPrinted("[]", "[]");
    assertPrinted("[1, true, null]", "[1 true null]");
    assertPrinted("{}", "(object)");
    assertPrinted(
        "{name: 1, \"two words\": 2, 'three': 3, null: 4}",
        "(object (\"name\" 1) (\"two words\" 2) (\"three\" 3) (\"null\" 4))");

    ParseResult<Expr> str = ExpressionParser.parse("\"a\\nb\\tc\\rd\\\\e\\'f\\\"g\\u0041\\u03b1\"");
    assertTrue(str.isOk(), () -> "Errors: " + str.errors());
    assertEquals("a\nb\tc\rd\\e'f\"gA\u03b1", ((Expr.StringLiteral) str.value()).value());

    ParseResult<Expr> singleQuoted = ExpressionParser.parse("'it\\'s ok'");
    assertTrue(singleQuoted.isOk());
    assertEquals("it's ok", ((Expr.StringLiteral) singleQuoted.value()).value());
  }

  @Test
  void allSixRootsAreAccepted() {
    assertPrinted("$json", "$json");
    assertPrinted("$node", "$node");
    assertPrinted("$trigger", "$trigger");
    assertPrinted("$run", "$run");
    assertPrinted("$env", "$env");
    assertPrinted("$vars", "$vars");
  }

  @Test
  void questionDotFollowedByDigitSplitsIntoTernaryAndInvalidLeadingDotNumber() {
    ParseResult<Expr> result = ExpressionParser.parse("$json.a ?.5 : 1");
    assertFalse(result.isOk());
    assertEquals(1, result.errors().size());
    ExpressionError err = result.errors().getFirst();
    assertEquals(ExpressionErrorCode.INVALID_NUMBER, err.code());
    assertEquals("Write 0.5 instead of .5", err.message());
    assertEquals(new Span(9, 11, 1, 10), err.span());
  }

  @Test
  void lambdaScopeAndPlacementRules() {
    assertPrinted(
        "map($json.items, x => x.price > 10)",
        "(call map (. $json items) (=> (x) (> (. x price) 10)))");
    assertPrinted(
        "map($json.items, (x, i) => x + i)", "(call map (. $json items) (=> (x i) (+ x i)))");
    assertPrinted(
        "map($json.rows, r => filter(r, c => c > 0))",
        "(call map (. $json rows) (=> (r) (call filter r (=> (c) (> c 0)))))");
    assertPrinted(
        "map($json.a, x => map(x, y => x + y))",
        "(call map (. $json a) (=> (x) (call map x (=> (y) (+ x y)))))");

    // Unknown identifier inside a lambda body
    ParseResult<Expr> unknownInLambda = ExpressionParser.parse("map($json.items, x => y)");
    assertFalse(unknownInLambda.isOk());
    assertEquals(
        ExpressionErrorCode.UNKNOWN_IDENTIFIER, unknownInLambda.errors().getFirst().code());
    assertEquals(new Span(22, 23, 1, 23), unknownInLambda.errors().getFirst().span());

    // Param not visible outside its body
    ParseResult<Expr> leaked = ExpressionParser.parse("map($json.items, x => x) + x");
    assertFalse(leaked.isOk());
    assertEquals(ExpressionErrorCode.UNKNOWN_IDENTIFIER, leaked.errors().getFirst().code());
    assertEquals(new Span(27, 28, 1, 28), leaked.errors().getFirst().span());

    // Lambda outside direct call argument
    for (String bad : List.of("x => x + 1", "(x => x)", "[x => x]", "map($json.a, (x => x))")) {
      ParseResult<Expr> res = ExpressionParser.parse(bad);
      assertFalse(res.isOk(), () -> "Expected failure for " + bad);
      assertEquals(
          ExpressionErrorCode.LAMBDA_NOT_ALLOWED,
          res.errors().getFirst().code(),
          () -> "Unexpected errors for " + bad + ": " + res.errors());
    }
  }

  @Test
  void disallowedConstructsAreRejected() {
    for (String bad :
        List.of("$json.a()", "1 === 1", "$json.a = 1", "`hello`", "new Date()", "// comment")) {
      ParseResult<Expr> res = ExpressionParser.parse(bad);
      assertFalse(res.isOk(), () -> "Expected failure for " + bad);
    }
  }

  @Test
  void roundTripParsePrintParseProducesIdenticalAst() {
    List<String> samples =
        List.of(
            "1 + 2 * 3",
            "(1 + 2) * 3",
            "$json.a ? 0.5 : 1",
            "$json.a ? $json.b : $json.c ? 1 : 2",
            "$json.a ?? $json.b || $json.c && !false",
            "-$json.x + 10 / 2 % 3",
            "$node.Lead.json.items[0]?.name",
            "$json.arr[1:3]",
            "$json.arr[1:]",
            "$json.arr[:3]",
            "$json.arr[:]",
            "$json.arr?.[0]",
            "$json.arr?.[1:2]",
            "[1, \"two\\nlines\", true, null, {a: 1, \"b c\": [2]}]",
            "map($json.items, x => x.price > 10)",
            "map($json.items, (x, i) => x + i)",
            "round($json.score * 100)",
            "now()");

    for (String sample : samples) {
      ParseResult<Expr> first = ExpressionParser.parse(sample);
      assertTrue(first.isOk(), () -> "First parse failed for: " + sample + " -> " + first.errors());
      String canonical = AstPrinter.print(first.value());
      String printedSource = AstPrinter.printSource(first.value());
      ParseResult<Expr> second = ExpressionParser.parse(printedSource);
      assertTrue(
          second.isOk(),
          () ->
              "Round-trip parse failed for: "
                  + printedSource
                  + " (from "
                  + sample
                  + ") -> "
                  + second.errors());
      assertEquals(canonical, AstPrinter.print(second.value()), () -> "Mismatch for: " + sample);
    }
  }

  private static void assertPrinted(String input, String expected) {
    ParseResult<Expr> res = ExpressionParser.parse(input);
    assertTrue(res.isOk(), () -> "Expected ok for '" + input + "' but got " + res.errors());
    assertEquals(expected, AstPrinter.print(res.value()));
  }
}
