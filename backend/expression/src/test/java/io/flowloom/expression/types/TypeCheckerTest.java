package io.flowloom.expression.types;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.expression.EvalResult;
import io.flowloom.expression.EvaluationContext;
import io.flowloom.expression.EvaluationErrorCode;
import io.flowloom.expression.Evaluator;
import io.flowloom.expression.FunctionRegistry;
import io.flowloom.expression.ParseResult;
import io.flowloom.expression.Template;
import io.flowloom.expression.TemplateParser;
import io.flowloom.expression.functions.StandardFunctions;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class TypeCheckerTest {

  private static final FunctionRegistry REGISTRY = StandardFunctions.registry();

  private static List<TypeDiagnostic> check(String templateText, TypeEnvironment env) {
    ParseResult<Template> parsed = TemplateParser.parse(templateText);
    assertTrue(parsed.isOk(), "Expected template to parse: " + parsed.errors());
    return TypeChecker.check(parsed.value(), env, REGISTRY);
  }

  @Test
  void flagsUnknownFieldOnClosedObjectWithExactFieldNameSpan() {
    TypeEnvironment env =
        new TypeEnvironment(
            Type.closedObj(Map.of("total", Type.num(), "currency", Type.str())),
            Map.of(),
            Type.any());

    String input = "{{ $json.totl }}";
    List<TypeDiagnostic> diags = check(input, env);
    assertEquals(1, diags.size());
    TypeDiagnostic d = diags.getFirst();
    assertEquals("totl", input.substring(d.start(), d.end()));
    assertEquals("Field 'totl' does not exist. Known fields: currency, total", d.message());

    // Open object allows unknown fields without error
    TypeEnvironment openEnv =
        new TypeEnvironment(Type.openObj(Map.of("total", Type.num())), Map.of(), Type.any());
    assertEquals(List.of(), check(input, openEnv));

    // Any never errors
    assertEquals(List.of(), check("{{ $json.anything.deep.field }}", TypeEnvironment.empty()));
  }

  @Test
  void flagsFieldAccessOnPrimitives() {
    TypeEnvironment env =
        new TypeEnvironment(
            Type.closedObj(
                Map.of(
                    "s", Type.str(),
                    "n", Type.num(),
                    "b", Type.bool(),
                    "nil", Type.nullType())),
            Map.of(),
            Type.any());

    assertEquals("Cannot read 'x' of text", check("{{ $json.s.x }}", env).getFirst().message());
    assertEquals("Cannot read 'x' of number", check("{{ $json.n.x }}", env).getFirst().message());
    assertEquals(
        "Cannot read 'x' of true-false", check("{{ $json.b.x }}", env).getFirst().message());
    assertEquals("Cannot read 'x' of null", check("{{ $json.nil.x }}", env).getFirst().message());
    // Null-safe access on null does not error
    assertEquals(List.of(), check("{{ $json.nil?.x }}", env));
  }

  @Test
  void flagsUnknownStepNamesAndChecksKnownStepOutputs() {
    TypeEnvironment env =
        new TypeEnvironment(
            Type.any(), Map.of("Order", Type.closedObj(Map.of("total", Type.num()))), Type.any());

    String input = "{{ $node[\"Nope\"].json.x }}";
    List<TypeDiagnostic> diags = check(input, env);
    assertEquals(1, diags.size());
    assertEquals("\"Nope\"", input.substring(diags.getFirst().start(), diags.getFirst().end()));
    assertEquals("No step named 'Nope' before this step", diags.getFirst().message());

    assertEquals(
        "No step named 'Nope' before this step",
        check("{{ $node.Nope.json.x }}", env).getFirst().message());

    // Known step + valid field -> ok
    assertEquals(List.of(), check("{{ $node[\"Order\"].json.total * 2 }}", env));
    // Known step + wrong field -> unknown field error
    assertTrue(
        check("{{ $node[\"Order\"].json.totl }}", env)
            .getFirst()
            .message()
            .contains("Field 'totl' does not exist"));
  }

  @Test
  void flagsUnknownFunctionsWithDidYouMeanSuggestionAndChecksArguments() {
    TypeEnvironment env =
        new TypeEnvironment(
            Type.closedObj(Map.of("total", Type.num(), "name", Type.str())), Map.of(), Type.any());

    String typo = "{{ uper(\"a\") }}";
    List<TypeDiagnostic> typoDiags = check(typo, env);
    assertEquals(1, typoDiags.size());
    assertEquals("uper", typo.substring(typoDiags.getFirst().start(), typoDiags.getFirst().end()));
    assertEquals("Unknown function 'uper'. Did you mean 'upper'?", typoDiags.getFirst().message());

    // Wrong argument type
    List<TypeDiagnostic> argDiags = check("{{ upper($json.total) }}", env);
    assertEquals(1, argDiags.size());
    assertEquals("upper() expects text, got a number", argDiags.getFirst().message());

    // Wrong argument count
    List<TypeDiagnostic> arityDiags = check("{{ upper() }}", env);
    assertEquals(1, arityDiags.size());
    assertTrue(arityDiags.getFirst().message().contains("expects 1 argument, got 0"));

    // Lambda parameter count check
    List<TypeDiagnostic> lambdaDiags = check("{{ map([1, 2], (a, b, c) => a) }}", env);
    assertEquals(1, lambdaDiags.size());
    assertTrue(lambdaDiags.getFirst().message().contains("at most 2 parameters"));

    // Valid lambda
    assertEquals(List.of(), check("{{ map([1, 2], (x, i) => x + i) }}", env));
  }

  @Test
  void flagsCertainOperatorTypeErrorsAndAcceptsAny() {
    TypeEnvironment env =
        new TypeEnvironment(
            Type.closedObj(
                Map.of(
                    "total", Type.num(),
                    "name", Type.str(),
                    "flag", Type.bool(),
                    "items", Type.arr(Type.num()),
                    "meta", Type.closedObj(Map.of("k", Type.str())))),
            Map.of(),
            Type.any());

    assertFalse(check("{{ $json.name * 2 }}", env).isEmpty());
    assertFalse(check("{{ $json.flag - 1 }}", env).isEmpty());
    assertFalse(check("{{ $json.total < $json.name }}", env).isEmpty());
    assertFalse(check("{{ -$json.name }}", env).isEmpty());
    assertFalse(check("{{ 'a' + $json.items }}", env).isEmpty());
    assertFalse(check("{{ $json.meta + 'a' }}", env).isEmpty());
    assertFalse(check("{{ $run.missing }}", env).isEmpty());
    assertFalse(check("{{ $env.SECRET }}", env).isEmpty());

    assertEquals(List.of(), check("{{ $json.total * 2 }}", env));
    assertEquals(List.of(), check("{{ $json.name + $json.total }}", env));
    assertEquals(List.of(), check("{{ $run.id }}", env));
    assertEquals(List.of(), check("{{ $json.x * 2 }}", TypeEnvironment.empty()));
  }

  @Test
  void consistencyWithEvaluatorAcrossThirtyPlusExpressions() {
    TypeEnvironment env =
        new TypeEnvironment(
            Type.closedObj(
                Map.of(
                    "name", Type.str(),
                    "amount", Type.num(),
                    "active", Type.bool(),
                    "items", Type.arr(Type.num()),
                    "nested", Type.closedObj(Map.of("city", Type.str())))),
            Map.of("Order", Type.closedObj(Map.of("total", Type.num()))),
            Type.closedObj(Map.of("source", Type.str())));

    EvaluationContext evalCtx =
        EvaluationContext.builder()
            .json(
                Map.of(
                    "name",
                    "Dana",
                    "amount",
                    new BigDecimal("250"),
                    "active",
                    true,
                    "items",
                    List.of(new BigDecimal("10"), new BigDecimal("20")),
                    "nested",
                    Map.of("city", "Pune")))
            .node(Map.of("Order", Map.of("json", Map.of("total", new BigDecimal("50")))))
            .trigger(Map.of("source", "manual"))
            .run(Map.of("id", "run-1", "startedAt", "2026-12-21T00:00:00Z"))
            .env(Map.of())
            .vars(Map.of())
            .functions(REGISTRY)
            .build();

    List<String> validCases =
        List.of(
            "{{ $json.name }}",
            "{{ $json.amount * 2 }}",
            "{{ $json.amount + 10 }}",
            "{{ $json.amount - 5 }}",
            "{{ $json.amount / 2 }}",
            "{{ $json.amount % 7 }}",
            "{{ -$json.amount }}",
            "{{ $json.amount > 100 }}",
            "{{ $json.amount <= 250 }}",
            "{{ $json.name == 'Dana' }}",
            "{{ $json.name != 'Bob' }}",
            "{{ $json.name < 'Zoe' }}",
            "{{ 'Hi ' + $json.name }}",
            "{{ $json.name + $json.amount }}",
            "{{ $json.active && $json.amount > 0 }}",
            "{{ !$json.active || $json.amount == 250 }}",
            "{{ $json.active ? $json.name : 'guest' }}",
            "{{ $json.name ?? 'fallback' }}",
            "{{ $json.nested.city }}",
            "{{ $json.items[0] }}",
            "{{ upper($json.name) }}",
            "{{ lower($json.nested.city) }}",
            "{{ length($json.items) }}",
            "{{ round($json.amount / 3, 2) }}",
            "{{ $node[\"Order\"].json.total + $json.amount }}",
            "{{ $trigger.source }}",
            "{{ $run.id }}",
            "{{ $run.startedAt }}");

    for (String expr : validCases) {
      Template tpl = TemplateParser.parse(expr).value();
      List<TypeDiagnostic> diags = TypeChecker.check(tpl, env, REGISTRY);
      assertEquals(List.of(), diags, "Expected no type error for " + expr);
      EvalResult result = Evaluator.render(tpl, evalCtx);
      assertTrue(result.isOk(), "Expected evaluator to succeed for " + expr + " but got " + result);
    }

    List<String> certainTypeErrorCases =
        List.of(
            "{{ $json.name * 2 }}",
            "{{ $json.active - 1 }}",
            "{{ $json.amount < $json.name }}",
            "{{ -$json.name }}",
            "{{ upper($json.amount) }}",
            "{{ $json.name + $json.items }}",
            "{{ $json.name.sub }}",
            "{{ $json.amount.sub }}");

    for (String expr : certainTypeErrorCases) {
      Template tpl = TemplateParser.parse(expr).value();
      List<TypeDiagnostic> diags = TypeChecker.check(tpl, env, REGISTRY);
      assertFalse(diags.isEmpty(), "Expected type error for " + expr);
      EvalResult result = Evaluator.render(tpl, evalCtx);
      assertFalse(result.isOk(), "Expected evaluator to fail for " + expr);
      assertTrue(
          result.error().code() == EvaluationErrorCode.TYPE_ERROR
              || result.error().code() == EvaluationErrorCode.FUNCTION_ERROR,
          "Unexpected error code for " + expr + ": " + result.error());
    }
  }
}
