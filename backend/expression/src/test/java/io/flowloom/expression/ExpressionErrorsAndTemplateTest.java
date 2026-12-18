package io.flowloom.expression;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class ExpressionErrorsAndTemplateTest {

  @Test
  void everyErrorCodeReportsExactSpanAndFriendlyMessage() {
    // SYNTAX_ERROR
    ParseResult<Expr> syn = ExpressionParser.parse("1 + )");
    assertFalse(syn.isOk());
    assertThrows(IllegalStateException.class, syn::value);
    ExpressionError synErr = syn.errors().getFirst();
    assertEquals(ExpressionErrorCode.SYNTAX_ERROR, synErr.code());
    assertEquals(new Span(4, 5, 1, 5), synErr.span());
    assertEquals("Unexpected ')'", synErr.message());
    assertFalse(synErr.message().contains("extraneous"));
    assertFalse(synErr.message().contains("expecting"));

    // UNCLOSED_EXPRESSION
    ParseResult<Template> unclosed = TemplateParser.parse("Hi {{ $json.name");
    assertFalse(unclosed.isOk());
    ExpressionError unclosedErr = unclosed.errors().getFirst();
    assertEquals(ExpressionErrorCode.UNCLOSED_EXPRESSION, unclosedErr.code());
    assertEquals(new Span(3, 5, 1, 4), unclosedErr.span());
    assertEquals("Missing closing '}}'", unclosedErr.message());

    // EMPTY_EXPRESSION
    ParseResult<Template> empty = TemplateParser.parse("Hi {{   }}!");
    assertFalse(empty.isOk());
    ExpressionError emptyErr = empty.errors().getFirst();
    assertEquals(ExpressionErrorCode.EMPTY_EXPRESSION, emptyErr.code());
    assertEquals(new Span(3, 10, 1, 4), emptyErr.span());

    // UNTERMINATED_STRING
    ParseResult<Expr> unterm = ExpressionParser.parse("\"hello");
    assertFalse(unterm.isOk());
    ExpressionError untermErr = unterm.errors().getFirst();
    assertEquals(ExpressionErrorCode.UNTERMINATED_STRING, untermErr.code());
    assertEquals(new Span(0, 6, 1, 1), untermErr.span());

    // INVALID_ESCAPE (\q and bad unicode)
    ParseResult<Expr> badEsc = ExpressionParser.parse("\"ab\\qcd\"");
    assertFalse(badEsc.isOk());
    ExpressionError badEscErr = badEsc.errors().getFirst();
    assertEquals(ExpressionErrorCode.INVALID_ESCAPE, badEscErr.code());
    assertEquals(new Span(3, 5, 1, 4), badEscErr.span());

    ParseResult<Expr> badUni = ExpressionParser.parse("\"\\u12G4\"");
    assertFalse(badUni.isOk());
    ExpressionError badUniErr = badUni.errors().getFirst();
    assertEquals(ExpressionErrorCode.INVALID_ESCAPE, badUniErr.code());
    assertEquals(new Span(1, 7, 1, 2), badUniErr.span());

    // Lone surrogates rejected; valid surrogate pair gives emoji
    for (String badSurr : java.util.List.of("'\\ud83d'", "'\\ude00'", "'\\ud83d\\u0041'")) {
      ParseResult<Expr> r = ExpressionParser.parse(badSurr);
      assertFalse(r.isOk(), () -> "Expected INVALID_ESCAPE for " + badSurr);
      assertEquals(ExpressionErrorCode.INVALID_ESCAPE, r.errors().getFirst().code());
      assertEquals(new Span(1, 7, 1, 2), r.errors().getFirst().span());
    }
    ParseResult<Expr> goodPair = ExpressionParser.parse("'\\ud83d\\ude00'");
    assertTrue(goodPair.isOk(), () -> "Expected emoji, got " + goodPair.errors());
    assertEquals("\uD83D\uDE00", ((Expr.StringLiteral) goodPair.value()).value());

    // INVALID_NUMBER (leading dot, hex, malformed)
    ParseResult<Expr> leadingDot = ExpressionParser.parse(".25");
    assertFalse(leadingDot.isOk());
    assertEquals(ExpressionErrorCode.INVALID_NUMBER, leadingDot.errors().getFirst().code());
    assertEquals("Write 0.25 instead of .25", leadingDot.errors().getFirst().message());
    assertEquals(new Span(0, 3, 1, 1), leadingDot.errors().getFirst().span());

    ParseResult<Expr> hex = ExpressionParser.parse("0x1F");
    assertFalse(hex.isOk());
    assertEquals(ExpressionErrorCode.INVALID_NUMBER, hex.errors().getFirst().code());
    assertEquals(new Span(0, 4, 1, 1), hex.errors().getFirst().span());

    ParseResult<Expr> malformedNum = ExpressionParser.parse("1.2.3");
    assertFalse(malformedNum.isOk());
    assertEquals(ExpressionErrorCode.INVALID_NUMBER, malformedNum.errors().getFirst().code());
    assertEquals(new Span(0, 5, 1, 1), malformedNum.errors().getFirst().span());

    // UNKNOWN_ROOT
    ParseResult<Expr> badRoot = ExpressionParser.parse("$secret.key");
    assertFalse(badRoot.isOk());
    ExpressionError rootErr = badRoot.errors().getFirst();
    assertEquals(ExpressionErrorCode.UNKNOWN_ROOT, rootErr.code());
    assertEquals(new Span(0, 7, 1, 1), rootErr.span());

    // UNKNOWN_IDENTIFIER
    ParseResult<Expr> badIdent = ExpressionParser.parse("foo + 1");
    assertFalse(badIdent.isOk());
    ExpressionError identErr = badIdent.errors().getFirst();
    assertEquals(ExpressionErrorCode.UNKNOWN_IDENTIFIER, identErr.code());
    assertEquals(new Span(0, 3, 1, 1), identErr.span());

    // LAMBDA_NOT_ALLOWED
    ParseResult<Expr> badLambda = ExpressionParser.parse("x => x");
    assertFalse(badLambda.isOk());
    ExpressionError lamErr = badLambda.errors().getFirst();
    assertEquals(ExpressionErrorCode.LAMBDA_NOT_ALLOWED, lamErr.code());
    assertEquals(new Span(0, 6, 1, 1), lamErr.span());
  }

  @Test
  void multilineAndEmojiUtf16SpansAreExact() {
    // Line 1: "line1\n" (6 chars: 0..5)
    // Line 2: "line2\n" (6 chars: 6..11)
    // Line 3: "Hi 😀 {{ $bad }}"
    // Offsets on line 3:
    //   12:'H', 13:'i', 14:' ', 15..16:'😀' (2 UTF-16 units), 17:' ', 18:'{', 19:'{', 20:' ',
    //   21..24:'$bad' (4 chars, end=25), line=3, column=(21 - 12) + 1 = 10
    String template = "line1\nline2\nHi \uD83D\uDE00 {{ $bad }}";
    ParseResult<Template> res = TemplateParser.parse(template);
    assertFalse(res.isOk());
    ExpressionError err = res.errors().getFirst();
    assertEquals(ExpressionErrorCode.UNKNOWN_ROOT, err.code());
    assertEquals(new Span(21, 25, 3, 10), err.span());
    assertEquals("$bad", template.substring(err.span().start(), err.span().end()));

    // Emoji INSIDE an expression string literal before an error
    // "'😀' + $bad":
    //   0:'\'', 1..2:'😀', 3:'\'', 4:' ', 5:'+', 6:' ', 7..10:'$bad' (end=11), col=8
    String expr = "'\uD83D\uDE00' + $bad";
    ParseResult<Expr> exprRes = ExpressionParser.parse(expr);
    assertFalse(exprRes.isOk());
    ExpressionError exprErr = exprRes.errors().getFirst();
    assertEquals(ExpressionErrorCode.UNKNOWN_ROOT, exprErr.code());
    assertEquals(new Span(7, 11, 1, 8), exprErr.span());
    assertEquals("$bad", expr.substring(exprErr.span().start(), exprErr.span().end()));
  }

  @Test
  void templateScanningCasesAndSingleExpressionFlag() {
    // Plain text only
    ParseResult<Template> plain = TemplateParser.parse("Hello world");
    assertTrue(plain.isOk());
    assertFalse(plain.value().isSingleExpression());
    assertEquals(1, plain.value().segments().size());
    assertEquals(
        new Segment.TextSegment("Hello world", new Span(0, 11, 1, 1)),
        plain.value().segments().getFirst());

    // Empty template
    ParseResult<Template> empty = TemplateParser.parse("");
    assertTrue(empty.isOk());
    assertFalse(empty.value().isSingleExpression());
    assertTrue(empty.value().segments().isEmpty());

    // Mixed text
    ParseResult<Template> mixed = TemplateParser.parse("Hi {{ $json.name }}!");
    assertTrue(mixed.isOk());
    assertFalse(mixed.value().isSingleExpression());
    assertEquals(3, mixed.value().segments().size());

    // Escaped \{{ and stray }}
    ParseResult<Template> escaped = TemplateParser.parse("Literal \\{{ not expr }} and }}");
    assertTrue(escaped.isOk());
    assertEquals(1, escaped.value().segments().size());
    assertEquals(
        "Literal {{ not expr }} and }}",
        ((Segment.TextSegment) escaped.value().segments().getFirst()).text());

    // '}}' inside string literals
    ParseResult<Template> bracesInString = TemplateParser.parse("{{ '}}' }}");
    assertTrue(bracesInString.isOk(), () -> "Errors: " + bracesInString.errors());
    assertTrue(bracesInString.value().isSingleExpression());
    Segment.ExpressionSegment seg =
        (Segment.ExpressionSegment) bracesInString.value().segments().getFirst();
    assertEquals("\"}}\"", AstPrinter.print(seg.expr()));

    // isSingleExpression with surrounding whitespace
    ParseResult<Template> singleWithWs = TemplateParser.parse("  \n {{ $json.a }} \t ");
    assertTrue(singleWithWs.isOk());
    assertTrue(singleWithWs.value().isSingleExpression());

    // Two expressions -> not single
    ParseResult<Template> twoExprs = TemplateParser.parse("{{ $json.a }}{{ $json.b }}");
    assertTrue(twoExprs.isOk());
    assertFalse(twoExprs.value().isSingleExpression());
  }

  @Test
  void templateScannerHandlesNestedObjectLiteralsAndBracesInStrings() {
    ParseResult<Template> nested = TemplateParser.parse("{{ {a: {b: 1}} }}");
    assertTrue(nested.isOk(), () -> "Errors: " + nested.errors());
    assertTrue(nested.value().isSingleExpression());
    Segment.ExpressionSegment nestedSeg =
        (Segment.ExpressionSegment) nested.value().segments().getFirst();
    assertEquals("(object (\"a\" (object (\"b\" 1))))", AstPrinter.print(nestedSeg.expr()));

    ParseResult<Template> tight = TemplateParser.parse("{{ {a:1}}}");
    assertTrue(tight.isOk(), () -> "Errors: " + tight.errors());
    assertTrue(tight.value().isSingleExpression());
    assertEquals(1, tight.value().segments().size());
    Segment.ExpressionSegment tightSeg =
        (Segment.ExpressionSegment) tight.value().segments().getFirst();
    assertEquals("(object (\"a\" 1))", AstPrinter.print(tightSeg.expr()));

    ParseResult<Template> deepWithTrailing = TemplateParser.parse("{{ {a: {b: {c: 1}}} }} x");
    assertTrue(deepWithTrailing.isOk(), () -> "Errors: " + deepWithTrailing.errors());
    assertFalse(deepWithTrailing.value().isSingleExpression());
    assertEquals(2, deepWithTrailing.value().segments().size());
    assertEquals(
        new Segment.TextSegment(" x", new Span(22, 24, 1, 23)),
        deepWithTrailing.value().segments().get(1));

    ParseResult<Template> openBraceStr = TemplateParser.parse("{{ '{' }}");
    assertTrue(openBraceStr.isOk(), () -> "Errors: " + openBraceStr.errors());
    assertEquals(
        "\"{\"",
        AstPrinter.print(
            ((Segment.ExpressionSegment) openBraceStr.value().segments().getFirst()).expr()));

    ParseResult<Template> closeBraceStr = TemplateParser.parse("{{ '}' }}");
    assertTrue(closeBraceStr.isOk(), () -> "Errors: " + closeBraceStr.errors());
    assertEquals(
        "\"}\"",
        AstPrinter.print(
            ((Segment.ExpressionSegment) closeBraceStr.value().segments().getFirst()).expr()));

    ParseResult<Template> unclosedObj = TemplateParser.parse("{{ {a:1 }}");
    assertFalse(unclosedObj.isOk());
    assertEquals(ExpressionErrorCode.UNCLOSED_EXPRESSION, unclosedObj.errors().getFirst().code());
    assertEquals(new Span(0, 2, 1, 1), unclosedObj.errors().getFirst().span());
  }

  @Test
  void astDepthAllows64NestedConstructsAnd150MembersAndRejects65Or201Binary() {
    // 64 nested "(" accepted; 65 rejected with exact span at 65th '('
    assertTrue(ExpressionParser.parse("(".repeat(64) + "1" + ")".repeat(64)).isOk());
    ParseResult<Expr> paren65 = ExpressionParser.parse("(".repeat(65) + "1" + ")".repeat(65));
    assertFalse(paren65.isOk());
    assertEquals(ExpressionErrorCode.TOO_DEEP, paren65.errors().getFirst().code());
    assertEquals(new Span(64, 65, 1, 65), paren65.errors().getFirst().span());

    // 64 nested "f(" accepted; 65 rejected with exact span at 65th '('
    assertTrue(ExpressionParser.parse("f(".repeat(64) + "1" + ")".repeat(64)).isOk());
    ParseResult<Expr> call65 = ExpressionParser.parse("f(".repeat(65) + "1" + ")".repeat(65));
    assertFalse(call65.isOk());
    assertEquals(ExpressionErrorCode.TOO_DEEP, call65.errors().getFirst().code());
    assertEquals(new Span(129, 130, 1, 130), call65.errors().getFirst().span());

    // 64 nested "[" accepted; 65 rejected with exact span at 65th '['
    assertTrue(ExpressionParser.parse("[".repeat(64) + "1" + "]".repeat(64)).isOk());
    ParseResult<Expr> arr65 = ExpressionParser.parse("[".repeat(65) + "1" + "]".repeat(65));
    assertFalse(arr65.isOk());
    assertEquals(ExpressionErrorCode.TOO_DEEP, arr65.errors().getFirst().code());
    assertEquals(new Span(64, 65, 1, 65), arr65.errors().getFirst().span());

    // 64 nested "{a:" accepted; 65 rejected with exact span at 65th '{'
    assertTrue(ExpressionParser.parse("{a:".repeat(64) + "1" + "}".repeat(64)).isOk());
    ParseResult<Expr> obj65 = ExpressionParser.parse("{a:".repeat(65) + "1" + "}".repeat(65));
    assertFalse(obj65.isOk());
    assertEquals(ExpressionErrorCode.TOO_DEEP, obj65.errors().getFirst().code());
    assertEquals(new Span(192, 193, 1, 193), obj65.errors().getFirst().span());

    // 64 nested "f(x => " accepted; 65 rejected with exact span at 65th '('
    assertTrue(ExpressionParser.parse("f(x => ".repeat(64) + "x" + ")".repeat(64)).isOk());
    ParseResult<Expr> lam65 = ExpressionParser.parse("f(x => ".repeat(65) + "x" + ")".repeat(65));
    assertFalse(lam65.isOk());
    assertEquals(ExpressionErrorCode.TOO_DEEP, lam65.errors().getFirst().code());
    assertEquals(new Span(64 * 7 + 1, 64 * 7 + 2, 1, 64 * 7 + 2), lam65.errors().getFirst().span());

    // 150 member accesses accepted
    ParseResult<Expr> members150 = ExpressionParser.parse("$json" + ".a".repeat(150));
    assertTrue(members150.isOk(), () -> "Errors: " + members150.errors());

    // 201 binary '+' rejected with TOO_DEEP
    ParseResult<Expr> plus201 = ExpressionParser.parse("1" + "+1".repeat(201));
    assertFalse(plus201.isOk());
    assertEquals(ExpressionErrorCode.TOO_DEEP, plus201.errors().getFirst().code());
  }

  @Test
  void numberLiteralBoundsEnforcedFastWithExactSpans() {
    // 1e308 ok, 1e309 too large
    assertTrue(ExpressionParser.parse("1e308").isOk());
    ParseResult<Expr> tooLarge = ExpressionParser.parse("1e309");
    assertFalse(tooLarge.isOk());
    assertEquals(ExpressionErrorCode.INVALID_NUMBER, tooLarge.errors().getFirst().code());
    assertEquals("Number is too large", tooLarge.errors().getFirst().message());
    assertEquals(new Span(0, 5, 1, 1), tooLarge.errors().getFirst().span());

    // 1e-308 ok, 1e-309 too small
    assertTrue(ExpressionParser.parse("1e-308").isOk());
    ParseResult<Expr> tooSmall = ExpressionParser.parse("1e-309");
    assertFalse(tooSmall.isOk());
    assertEquals(ExpressionErrorCode.INVALID_NUMBER, tooSmall.errors().getFirst().code());
    assertEquals("Number is too small", tooSmall.errors().getFirst().message());
    assertEquals(new Span(0, 6, 1, 1), tooSmall.errors().getFirst().span());

    // 0e999999999 ok (zero)
    ParseResult<Expr> zeroHugeExp = ExpressionParser.parse("0e999999999");
    assertTrue(zeroHugeExp.isOk(), () -> "Errors: " + zeroHugeExp.errors());
    assertEquals("0", AstPrinter.print(zeroHugeExp.value()));

    // 1e999999999 and 1e-999999999 rejected in under 5 ms each (warm up JVM first)
    ExpressionParser.parse("1e999999999");
    long t0 = System.nanoTime();
    ParseResult<Expr> hugePos = ExpressionParser.parse("1e999999999");
    long dPosMs = (System.nanoTime() - t0) / 1_000_000L;
    assertFalse(hugePos.isOk());
    assertEquals(ExpressionErrorCode.INVALID_NUMBER, hugePos.errors().getFirst().code());
    assertEquals("Number is too large", hugePos.errors().getFirst().message());
    assertEquals(new Span(0, 11, 1, 1), hugePos.errors().getFirst().span());
    assertTrue(dPosMs < 5, () -> "Expected < 5 ms for 1e999999999 but took " + dPosMs + " ms");

    long t1 = System.nanoTime();
    ParseResult<Expr> hugeNeg = ExpressionParser.parse("1e-999999999");
    long dNegMs = (System.nanoTime() - t1) / 1_000_000L;
    assertFalse(hugeNeg.isOk());
    assertEquals(ExpressionErrorCode.INVALID_NUMBER, hugeNeg.errors().getFirst().code());
    assertEquals("Number is too small", hugeNeg.errors().getFirst().message());
    assertEquals(new Span(0, 12, 1, 1), hugeNeg.errors().getFirst().span());
    assertTrue(dNegMs < 5, () -> "Expected < 5 ms for 1e-999999999 but took " + dNegMs + " ms");

    // 34-digit integer ok, 35-digit integer rejected
    assertTrue(ExpressionParser.parse("1".repeat(34)).isOk());
    ParseResult<Expr> digits35 = ExpressionParser.parse("1".repeat(35));
    assertFalse(digits35.isOk());
    assertEquals(ExpressionErrorCode.INVALID_NUMBER, digits35.errors().getFirst().code());
    assertEquals("Number has too many digits", digits35.errors().getFirst().message());
    assertEquals(new Span(0, 35, 1, 1), digits35.errors().getFirst().span());
  }

  @Test
  void safetyLimitsEnforcedWithoutThrowing() {
    // 10,001-char template -> TOO_LONG
    ParseResult<Template> longTpl = TemplateParser.parse("a".repeat(10_001));
    assertFalse(longTpl.isOk());
    assertEquals(ExpressionErrorCode.TOO_LONG, longTpl.errors().getFirst().code());

    // 2,001-char expression -> TOO_LONG
    ParseResult<Expr> longExpr = ExpressionParser.parse("1".repeat(2_001));
    assertFalse(longExpr.isOk());
    assertEquals(ExpressionErrorCode.TOO_LONG, longExpr.errors().getFirst().code());

    // 101 expressions -> TOO_MANY_EXPRESSIONS
    ParseResult<Template> tooMany = TemplateParser.parse("{{ 1 }}".repeat(101));
    assertFalse(tooMany.isOk());
    assertEquals(ExpressionErrorCode.TOO_MANY_EXPRESSIONS, tooMany.errors().getFirst().code());

    // 65 '(' -> TOO_DEEP
    ParseResult<Expr> deep65 = ExpressionParser.parse("(".repeat(65) + "1" + ")".repeat(65));
    assertFalse(deep65.isOk());
    assertEquals(ExpressionErrorCode.TOO_DEEP, deep65.errors().getFirst().code());

    // 10,000 '(' -> rejected cleanly (TOO_LONG / TOO_DEEP) without StackOverflowError
    ParseResult<Expr> deep10k = ExpressionParser.parse("(".repeat(10_000));
    assertFalse(deep10k.isOk());

    // 250 '+' chain (501 chars, < 2,000) -> TOO_DEEP
    String chain250 = "1" + "+1".repeat(250);
    ParseResult<Expr> deepChain = ExpressionParser.parse(chain250);
    assertFalse(deepChain.isOk());
    assertEquals(ExpressionErrorCode.TOO_DEEP, deepChain.errors().getFirst().code());

    // 1,000 '+' chain -> rejected cleanly without throwing
    String chain1k = "1" + "+1".repeat(1_000);
    ParseResult<Expr> hugeChain = ExpressionParser.parse(chain1k);
    assertFalse(hugeChain.isOk());

    // Null inputs -> ParseResult failure, never throws
    assertFalse(ExpressionParser.parse(null).isOk());
    assertFalse(TemplateParser.parse(null).isOk());
  }

  @Test
  void malformedInputsProduceZeroSystemErrOutput() {
    PrintStream originalErr = System.err;
    ByteArrayOutputStream captured = new ByteArrayOutputStream();
    System.setErr(new PrintStream(captured, true, StandardCharsets.UTF_8));
    try {
      ExpressionParser.parse("1 + ) * @ `");
      ExpressionParser.parse("\"unterminated");
      ExpressionParser.parse("$unknown..foo(((");
      TemplateParser.parse("{{ 1 + }} {{ unclosed");
    } finally {
      System.setErr(originalErr);
    }
    assertEquals("", captured.toString(StandardCharsets.UTF_8));
  }
}
