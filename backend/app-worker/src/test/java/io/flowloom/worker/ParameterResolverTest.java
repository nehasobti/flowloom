package io.flowloom.worker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.expression.EvaluationContext;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ParameterResolverTest {

  private static final UUID RUN_ID = UUID.fromString("01960000-0000-7000-8000-000000000001");
  private static final Instant STARTED_AT = Instant.parse("2026-12-19T10:00:00Z");
  private static final Clock FIXED_CLOCK = Clock.fixed(STARTED_AT, ZoneOffset.UTC);

  private static EvaluationContext sampleContext() {
    Map<String, Object> input =
        Map.of(
            "body", Map.of("name", "Dana", "amount", 250, "secret", "TOP-SECRET-VALUE-999"),
            "active", true,
            "tags", List.of("vip", "beta"));
    Map<String, Map<String, Object>> nodeOutputs = new LinkedHashMap<>();
    nodeOutputs.put("Enrich", Map.of("score", 42));
    nodeOutputs.put("Set 2", Map.of("x", "from-spaced-step"));
    Map<String, Object> triggerOutput = Map.of("body", Map.of("origin", "hook"));
    return ParameterResolver.buildContext(
        input, nodeOutputs, triggerOutput, RUN_ID, STARTED_AT, FIXED_CLOCK);
  }

  @Test
  void plainTextAndMapKeysStayUnchanged() {
    Map<String, Object> params =
        Map.of(
            "url",
            "https://api.example.com/items",
            "timeoutMs",
            5000,
            "followRedirects",
            true,
            "{{ not_resolved_key }}",
            "plain");

    ParameterResolver.Result result = ParameterResolver.resolve(params, sampleContext());
    ParameterResolver.Result.Ok ok = assertInstanceOf(ParameterResolver.Result.Ok.class, result);
    assertEquals("https://api.example.com/items", ok.parameters().get("url"));
    assertEquals(5000, ok.parameters().get("timeoutMs"));
    assertEquals(true, ok.parameters().get("followRedirects"));
    assertEquals("plain", ok.parameters().get("{{ not_resolved_key }}"));
  }

  @Test
  void mixedTemplateRendersAsString() {
    Map<String, Object> params =
        Map.of("values", Map.of("greeting", "Hi {{ upper($json.body.name) }}!"));

    ParameterResolver.Result result = ParameterResolver.resolve(params, sampleContext());
    ParameterResolver.Result.Ok ok = assertInstanceOf(ParameterResolver.Result.Ok.class, result);
    @SuppressWarnings("unchecked")
    Map<String, Object> values = (Map<String, Object>) ok.parameters().get("values");
    assertEquals("Hi DANA!", values.get("greeting"));
  }

  @Test
  void wholeFieldExpressionPreservesNativeType() {
    Map<String, Object> values = new LinkedHashMap<>();
    values.put("num", "  {{ $json.body.amount * 2 }}  ");
    values.put("flag", "{{ $json.active }}");
    values.put("obj", "{{ { label: $json.body.name, total: $json.body.amount } }}");
    values.put("arr", "{{ $json.tags }}");
    values.put("nil", "{{ null }}");

    ParameterResolver.Result result =
        ParameterResolver.resolve(Map.of("values", values), sampleContext());
    ParameterResolver.Result.Ok ok = assertInstanceOf(ParameterResolver.Result.Ok.class, result);
    @SuppressWarnings("unchecked")
    Map<String, Object> out = (Map<String, Object>) ok.parameters().get("values");

    assertEquals(new BigDecimal("500"), out.get("num"));
    assertEquals(Boolean.TRUE, out.get("flag"));
    assertEquals(Map.of("label", "Dana", "total", new BigDecimal("250")), out.get("obj"));
    assertEquals(List.of("vip", "beta"), out.get("arr"));
    assertTrue(out.containsKey("nil"));
    assertNull(out.get("nil"));
  }

  @Test
  void walksNestedMapsAndLists() {
    Map<String, Object> params =
        Map.of(
            "headers", Map.of("Authorization", "Bearer {{ $json.body.name }}"),
            "body",
                Map.of(
                    "items",
                    List.of(
                        Map.of("name", "{{ $json.body.name }}"),
                        Map.of("count", "{{ $json.body.amount }}"))));

    ParameterResolver.Result result = ParameterResolver.resolve(params, sampleContext());
    ParameterResolver.Result.Ok ok = assertInstanceOf(ParameterResolver.Result.Ok.class, result);

    @SuppressWarnings("unchecked")
    Map<String, Object> headers = (Map<String, Object>) ok.parameters().get("headers");
    assertEquals("Bearer Dana", headers.get("Authorization"));

    @SuppressWarnings("unchecked")
    Map<String, Object> body = (Map<String, Object>) ok.parameters().get("body");
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> items = (List<Map<String, Object>>) body.get("items");
    assertEquals("Dana", items.get(0).get("name"));
    assertEquals(new BigDecimal("250"), items.get(1).get("count"));
  }

  @Test
  void supportsNodeTriggerRunAndEmptyEnvRoots() {
    Map<String, Object> params =
        Map.of(
            "values",
            Map.of(
                "simpleNode", "{{ $node.Enrich.json.score }}",
                "spacedNode", "{{ $node[\"Set 2\"].json.x }}",
                "triggerOrigin", "{{ $trigger.body.origin }}",
                "runId", "{{ $run.id }}",
                "startedAt", "{{ $run.startedAt }}",
                "envKeys", "{{ keys($env) }}",
                "varsKeys", "{{ keys($vars) }}"));

    ParameterResolver.Result result = ParameterResolver.resolve(params, sampleContext());
    ParameterResolver.Result.Ok ok = assertInstanceOf(ParameterResolver.Result.Ok.class, result);
    @SuppressWarnings("unchecked")
    Map<String, Object> out = (Map<String, Object>) ok.parameters().get("values");

    assertEquals(new BigDecimal("42"), out.get("simpleNode"));
    assertEquals("from-spaced-step", out.get("spacedNode"));
    assertEquals("hook", out.get("triggerOrigin"));
    assertEquals(RUN_ID.toString(), out.get("runId"));
    assertEquals(STARTED_AT.toString(), out.get("startedAt"));
    assertEquals(List.of(), out.get("envKeys"));
    assertEquals(List.of(), out.get("varsKeys"));
  }

  @Test
  void parseErrorIncludesFieldPathAndExpressionWithoutLeakingInputData() {
    Map<String, Object> params = Map.of("values", Map.of("greeting", "Hi {{ $json. }}"));

    ParameterResolver.Result result = ParameterResolver.resolve(params, sampleContext());
    ParameterResolver.Result.Error err =
        assertInstanceOf(ParameterResolver.Result.Error.class, result);

    assertEquals("values.greeting", err.fieldPath());
    assertTrue(err.message().startsWith("values.greeting: "), err.message());
    assertTrue(err.message().contains("in {{ $json. }}"), err.message());
    assertFalse(err.message().contains("TOP-SECRET-VALUE-999"), err.message());
    assertFalse(err.message().contains("Dana"), err.message());
  }

  @Test
  void evaluationErrorIncludesNestedListFieldPathAndNoInputValues() {
    Map<String, Object> params =
        Map.of("body", Map.of("items", List.of(Map.of("name", "{{ $json.body.secret.missing }}"))));

    ParameterResolver.Result result = ParameterResolver.resolve(params, sampleContext());
    ParameterResolver.Result.Error err =
        assertInstanceOf(ParameterResolver.Result.Error.class, result);

    assertEquals("body.items[0].name", err.fieldPath());
    assertTrue(err.message().startsWith("body.items[0].name: "), err.message());
    assertTrue(err.message().contains("in {{ $json.body.secret.missing }}"), err.message());
    assertFalse(err.message().contains("TOP-SECRET-VALUE-999"), err.message());
  }
}
