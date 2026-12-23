package io.flowloom.api.node;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.nodes.core.HttpRequestNode;
import io.flowloom.nodes.core.IfNode;
import io.flowloom.nodes.core.ManualTriggerNode;
import io.flowloom.nodes.core.SetNode;
import io.flowloom.nodes.core.WebhookTriggerNode;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ParameterSchemaJsonTest {

  @Test
  @SuppressWarnings("unchecked")
  void serializesAllFiveNodeTypeSchemasToDraft202012Json() {
    Map<String, Object> set = ParameterSchemaJson.toJson(SetNode.DESCRIPTOR.parameters());
    assertNotNull(set);
    assertEquals(ParameterSchemaJson.DRAFT_2020_12, set.get("$schema"));
    assertEquals(List.of("values"), set.get("required"));
    Map<String, Object> setExt = (Map<String, Object>) set.get("x-flowloom");
    assertEquals(List.of("values", "keepInput"), setExt.get("order"));
    Map<String, Object> setProps = (Map<String, Object>) set.get("properties");
    Map<String, Object> setValuesExt =
        (Map<String, Object>) ((Map<String, Object>) setProps.get("values")).get("x-flowloom");
    assertEquals("typedMap", setValuesExt.get("widget"));

    Map<String, Object> ifSchema = ParameterSchemaJson.toJson(IfNode.DESCRIPTOR.parameters());
    assertNotNull(ifSchema);
    assertEquals(List.of("path", "operator", "value"), ifSchema.get("required"));
    Map<String, Object> ifExt = (Map<String, Object>) ifSchema.get("x-flowloom");
    assertEquals("True goes to the top output, False to the bottom.", ifExt.get("note"));
    Map<String, Object> ifProps = (Map<String, Object>) ifSchema.get("properties");
    Map<String, Object> pathExt =
        (Map<String, Object>) ((Map<String, Object>) ifProps.get("path")).get("x-flowloom");
    assertEquals("fieldPath", pathExt.get("format"));
    Map<String, Object> valueExt =
        (Map<String, Object>) ((Map<String, Object>) ifProps.get("value")).get("x-flowloom");
    assertEquals("typedValue", valueExt.get("widget"));
    assertEquals(
        Map.of("field", "operator", "values", List.of("greaterThan", "lessThan")),
        valueExt.get("numberWhen"));

    Map<String, Object> manual =
        ParameterSchemaJson.toJson(ManualTriggerNode.DESCRIPTOR.parameters());
    assertNotNull(manual);
    assertEquals(ParameterSchemaJson.DRAFT_2020_12, manual.get("$schema"));
    assertEquals("object", manual.get("type"));
    assertEquals(Map.of(), manual.get("properties"));
    Map<String, Object> manualExt = (Map<String, Object>) manual.get("x-flowloom");
    assertEquals("Runs when you press Run. No settings needed.", manualExt.get("note"));
    assertEquals(List.of(), manualExt.get("order"));

    Map<String, Object> webhook =
        ParameterSchemaJson.toJson(WebhookTriggerNode.DESCRIPTOR.parameters());
    assertNotNull(webhook);
    assertEquals(Map.of(), webhook.get("properties"));
    Map<String, Object> webhookExt = (Map<String, Object>) webhook.get("x-flowloom");
    assertNull(webhookExt.get("note"));
    assertEquals(List.of(), webhookExt.get("order"));

    Map<String, Object> http = ParameterSchemaJson.toJson(HttpRequestNode.DESCRIPTOR.parameters());
    assertNotNull(http);
    assertEquals(ParameterSchemaJson.DRAFT_2020_12, http.get("$schema"));
    assertEquals("object", http.get("type"));
    assertEquals(List.of("url"), http.get("required"));
    assertEquals(Boolean.TRUE, http.get("additionalProperties"));

    Map<String, Object> httpExt = (Map<String, Object>) http.get("x-flowloom");
    assertEquals(
        List.of("method", "url", "headers", "query", "body", "timeoutMs", "followRedirects"),
        httpExt.get("order"));

    Map<String, Object> props = (Map<String, Object>) http.get("properties");
    Map<String, Object> methodProp = (Map<String, Object>) props.get("method");
    assertEquals(List.of("GET", "POST", "PUT", "PATCH", "DELETE"), methodProp.get("enum"));
    assertEquals("GET", methodProp.get("default"));

    Map<String, Object> bodyProp = (Map<String, Object>) props.get("body");
    Map<String, Object> bodyExt = (Map<String, Object>) bodyProp.get("x-flowloom");
    assertEquals("json", bodyExt.get("widget"));
    assertEquals(
        Map.of("field", "method", "values", List.of("POST", "PUT", "PATCH")),
        bodyExt.get("visibleWhen"));

    Map<String, Object> timeoutProp = (Map<String, Object>) props.get("timeoutMs");
    assertEquals("integer", timeoutProp.get("type"));
    assertEquals(10_000, timeoutProp.get("default"));
    assertEquals(1, timeoutProp.get("minimum"));
    assertEquals(30_000, timeoutProp.get("maximum"));
    Map<String, Object> timeoutExt = (Map<String, Object>) timeoutProp.get("x-flowloom");
    assertEquals("seconds", timeoutExt.get("unit"));

    Map<String, Object> queryProp = (Map<String, Object>) props.get("query");
    Map<String, Object> queryAdd = (Map<String, Object>) queryProp.get("additionalProperties");
    assertTrue(
        ((List<?>) queryAdd.get("type")).containsAll(List.of("string", "number", "boolean")));
  }
}
