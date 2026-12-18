package io.flowloom.expression.functions;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.expression.EvalResult;
import io.flowloom.expression.EvaluationContext;
import io.flowloom.expression.Evaluator;
import io.flowloom.expression.Expr;
import io.flowloom.expression.ExpressionFunction;
import io.flowloom.expression.ExpressionParser;
import io.flowloom.expression.FunctionRegistry;
import io.flowloom.expression.FunctionSignature;
import io.flowloom.expression.ParseResult;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

class StandardFunctionsExamplesAndDocsTest {

  private static final Clock FIXED_CLOCK =
      Clock.fixed(Instant.parse("2026-06-15T12:00:00.000Z"), ZoneOffset.UTC);

  static Stream<ExpressionFunction> allFunctions() {
    return StandardFunctions.registry().asMap().values().stream();
  }

  @ParameterizedTest(name = "{0}")
  @MethodSource("allFunctions")
  void everySignatureExampleEvaluatesToExampleResult(ExpressionFunction fn) {
    FunctionSignature sig = fn.signature();
    ParseResult<Expr> parsed = ExpressionParser.parse(sig.example());
    assertTrue(
        parsed.isOk(), () -> "Example failed to parse for " + sig.name() + ": " + parsed.errors());

    EvaluationContext ctx =
        EvaluationContext.builder()
            .clock(FIXED_CLOCK)
            .functions(StandardFunctions.registry())
            .build();

    EvalResult result = Evaluator.evaluate(parsed.value(), sig.example(), ctx);
    assertTrue(
        result.isOk(),
        () -> "Example failed to evaluate for " + sig.name() + ": " + result.error());

    // Render result as compact JSON via toJson($json.val) to compare with sig.exampleResult()
    EvaluationContext jsonCtx =
        EvaluationContext.builder()
            .json(Map.of("val", result.value() == null ? new NullSentinel() : result.value()))
            .functions(StandardFunctions.registry())
            .build();
    String rendered;
    if (result.value() == null) {
      rendered = "null";
    } else {
      Expr toJsonExpr = ExpressionParser.parse("toJson($json.val)").value();
      EvalResult jsonRes = Evaluator.evaluate(toJsonExpr, jsonCtx);
      assertTrue(jsonRes.isOk(), () -> "toJson failed for " + sig.name() + ": " + jsonRes.error());
      rendered = (String) jsonRes.value();
    }
    assertEquals(
        sig.exampleResult(),
        rendered,
        () -> "Example result mismatch for " + sig.name() + " (" + sig.example() + ")");
  }

  private static final class NullSentinel {}

  @Test
  void registryCountAndArityDerivedFromSignatures() {
    FunctionRegistry registry = StandardFunctions.registry();
    assertEquals(82, registry.asMap().size());
    for (ExpressionFunction fn : registry.asMap().values()) {
      FunctionSignature sig = fn.signature();
      assertEquals(sig.name(), fn.name());
      assertEquals(sig.minArgs(), fn.minArgs());
      assertEquals(sig.maxArgs(), fn.maxArgs());
      for (int i = 0; i < sig.params().size() + 1; i++) {
        assertEquals(sig.isLambdaArg(i), fn.isLambdaArg(i));
      }
    }
  }

  @Test
  void generatedFunctionDocsMatchCommittedFile() throws IOException {
    String expected = FunctionDocsGenerator.renderMarkdown(StandardFunctions.registry());
    Path docsPath = Path.of("..", "..", "docs", "expression-functions.md").normalize();
    if (Boolean.getBoolean("flowloom.updateFunctionDocs")) {
      Files.createDirectories(docsPath.getParent());
      Files.writeString(docsPath, expected, StandardCharsets.UTF_8);
      return;
    }
    assertTrue(
        Files.exists(docsPath),
        "docs/expression-functions.md is missing; run with -Dflowloom.updateFunctionDocs=true to regenerate");
    String actual = Files.readString(docsPath, StandardCharsets.UTF_8);
    assertEquals(
        expected,
        actual,
        "docs/expression-functions.md is out of date; run with -Dflowloom.updateFunctionDocs=true to regenerate");
  }
}
