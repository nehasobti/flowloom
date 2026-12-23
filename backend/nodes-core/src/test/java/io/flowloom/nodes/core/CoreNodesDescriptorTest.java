package io.flowloom.nodes.core;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.node.HttpResponseData;
import io.flowloom.node.JsonCodec;
import io.flowloom.node.NodeContext;
import io.flowloom.node.NodeDescriptor;
import io.flowloom.node.NodeGroup;
import io.flowloom.node.NodeResult;
import io.flowloom.node.ParameterField;
import io.flowloom.node.ParameterProblem;
import io.flowloom.node.ParameterSchema;
import io.flowloom.node.ParameterValidator;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class CoreNodesDescriptorTest {

  @Test
  void everyNodeTypeAndExecutorHasExactlyOneDescriptorInFixedOrder() {
    List<NodeDescriptor> descriptors = CoreNodes.descriptors();
    assertEquals(NodeType.values().length, descriptors.size());

    Set<NodeType> seen = EnumSet.noneOf(NodeType.class);
    for (NodeDescriptor descriptor : descriptors) {
      assertTrue(seen.add(descriptor.type()), "Duplicate descriptor for " + descriptor.type());
      assertEquals(1, descriptor.version());
    }
    assertEquals(EnumSet.allOf(NodeType.class), seen);
    assertEquals(CoreNodes.executors().keySet(), seen);

    assertEquals(
        List.of(
            NodeType.MANUAL_TRIGGER,
            NodeType.WEBHOOK_TRIGGER,
            NodeType.SET,
            NodeType.IF,
            NodeType.HTTP_REQUEST),
        descriptors.stream().map(NodeDescriptor::type).toList());

    assertEquals(NodeGroup.TRIGGERS, descriptors.get(0).group());
    assertEquals("Manual trigger", descriptors.get(0).label());
    assertEquals("Webhook", descriptors.get(1).defaultName());
    assertEquals(NodeGroup.ACTIONS, descriptors.get(2).group());
  }

  @Test
  void parameterSchemasMatchPart1ScopeAndDefaultsPassValidation() {
    assertNotNull(ManualTriggerNode.DESCRIPTOR.parameters());
    assertEquals(
        "Runs when you press Run. No settings needed.",
        ManualTriggerNode.DESCRIPTOR.parameters().note());
    assertTrue(ManualTriggerNode.DESCRIPTOR.parameters().fields().isEmpty());

    assertNotNull(WebhookTriggerNode.DESCRIPTOR.parameters());
    assertNull(WebhookTriggerNode.DESCRIPTOR.parameters().note());
    assertTrue(WebhookTriggerNode.DESCRIPTOR.parameters().fields().isEmpty());

    assertNotNull(SetNode.DESCRIPTOR.parameters());
    assertEquals(
        List.of("values", "keepInput"),
        SetNode.DESCRIPTOR.parameters().fields().stream().map(ParameterField::key).toList());

    assertNotNull(IfNode.DESCRIPTOR.parameters());
    assertEquals(
        "True goes to the top output, False to the bottom.", IfNode.DESCRIPTOR.parameters().note());
    assertEquals(
        List.of("path", "operator", "value"),
        IfNode.DESCRIPTOR.parameters().fields().stream().map(ParameterField::key).toList());

    ParameterSchema httpSchema = HttpRequestNode.DESCRIPTOR.parameters();
    assertNotNull(httpSchema);
    assertEquals(
        List.of("method", "url", "headers", "query", "body", "timeoutMs", "followRedirects"),
        httpSchema.fields().stream().map(ParameterField::key).toList());

    Map<String, Object> defaults = new LinkedHashMap<>();
    for (ParameterField field : httpSchema.fields()) {
      switch (field) {
        case ParameterField.SelectField s -> defaults.put(s.key(), s.defaultValue());
        case ParameterField.TextField t ->
            defaults.put(
                t.key(), t.required() ? "https://api.example.com/items" : t.defaultValue());
        case ParameterField.DurationField d -> defaults.put(d.key(), d.defaultMs());
        case ParameterField.BooleanField b -> defaults.put(b.key(), b.defaultValue());
        case ParameterField.KeyValueField ignored -> {}
        case ParameterField.JsonField ignored -> {}
        case ParameterField.TypedMapField ignored -> {}
        case ParameterField.TypedValueField ignored -> {}
      }
    }
    assertEquals(List.of(), ParameterValidator.validate(httpSchema, defaults));
  }

  @Test
  void setNodeTreatsNullKeepInputAsTrue() {
    Map<String, Object> params = new LinkedHashMap<>();
    params.put("values", Map.of("added", "yes"));
    params.put("keepInput", null);
    Node node = new Node(new NodeId("s1"), NodeType.SET, "Set", params, new Position(0, 0));
    NodeResult result =
        new SetNode().execute(new NodeContext(node, Map.of("incoming", 1), UUID.randomUUID(), 1));
    assertTrue(result instanceof NodeResult.Success);
    assertEquals(Map.of("incoming", 1, "added", "yes"), ((NodeResult.Success) result).output());
  }

  @Test
  @SuppressWarnings("unchecked")
  void sharedSetAndIfParameterCasesMatchValidatorAndExecute() throws IOException {
    verifySharedCases("/set-parameter-cases.json", SetNode.PARAMETERS, new SetNode(), NodeType.SET);
    verifySharedCases("/if-parameter-cases.json", IfNode.PARAMETERS, new IfNode(), NodeType.IF);
  }

  @SuppressWarnings("unchecked")
  private void verifySharedCases(
      String resourcePath,
      ParameterSchema schema,
      io.flowloom.node.NodeExecutor executor,
      NodeType nodeType)
      throws IOException {
    List<Object> cases;
    try (InputStream in = CoreNodesDescriptorTest.class.getResourceAsStream(resourcePath)) {
      assertNotNull(in, "Missing " + resourcePath);
      String raw = new String(in.readAllBytes(), StandardCharsets.UTF_8);
      cases = (List<Object>) new MiniJsonParser(raw).parseValue();
    }
    assertTrue(cases.size() >= 10, "Expected comprehensive cases in " + resourcePath);

    for (Object item : cases) {
      Map<String, Object> testCase = (Map<String, Object>) item;
      String name = (String) testCase.get("name");
      Map<String, Object> params = (Map<String, Object>) testCase.get("parameters");
      Map<String, Object> expectedRaw = (Map<String, Object>) testCase.get("expected");

      Map<String, String> actual = new LinkedHashMap<>();
      for (ParameterProblem problem : ParameterValidator.validate(schema, params)) {
        actual.put(problem.field(), problem.message());
      }
      assertEquals(expectedRaw, actual, resourcePath + " mismatch for case: " + name);

      if (expectedRaw.isEmpty()) {
        Node node = new Node(new NodeId("n1"), nodeType, "Step", params, new Position(0, 0));
        NodeResult result =
            executor.execute(new NodeContext(node, Map.of("score", 10), UUID.randomUUID(), 1));
        assertTrue(
            result instanceof NodeResult.Success,
            resourcePath + " execute() rejected valid case '" + name + "': " + result);
      }
    }
  }

  @Test
  @SuppressWarnings("unchecked")
  void sharedHttpRequestParameterCasesMatchValidatorAndExecute() throws IOException {
    List<Object> cases;
    try (InputStream in =
        CoreNodesDescriptorTest.class.getResourceAsStream("/http-request-parameter-cases.json")) {
      assertNotNull(in, "Missing http-request-parameter-cases.json");
      String raw = new String(in.readAllBytes(), StandardCharsets.UTF_8);
      cases = (List<Object>) new MiniJsonParser(raw).parseValue();
    }

    assertTrue(cases.size() >= 20, "Expected shared cases to cover all required scenarios");
    HttpRequestNode executor = new HttpRequestNode();

    for (Object item : cases) {
      Map<String, Object> testCase = (Map<String, Object>) item;
      String name = (String) testCase.get("name");
      Map<String, Object> params = (Map<String, Object>) testCase.get("parameters");
      Map<String, Object> expectedRaw = (Map<String, Object>) testCase.get("expected");

      Map<String, String> actual = new LinkedHashMap<>();
      for (ParameterProblem problem :
          ParameterValidator.validate(HttpRequestNode.PARAMETERS, params)) {
        actual.put(problem.field(), problem.message());
      }
      assertEquals(expectedRaw, actual, "Mismatch for case: " + name);

      // Every valid non-expression case must also be accepted by HttpRequestNode.execute().
      boolean hasExpression =
          params.values().stream().anyMatch(v -> v instanceof String s && s.contains("{{"));
      if (expectedRaw.isEmpty() && !hasExpression) {
        Node node =
            new Node(
                new NodeId("http1"), NodeType.HTTP_REQUEST, "HTTP", params, new Position(0, 0));
        NodeContext ctx =
            new NodeContext(
                node,
                Map.of(),
                UUID.randomUUID(),
                1,
                req -> new HttpResponseData(200, Map.of("content-type", "text/plain"), new byte[0]),
                new JsonCodec() {
                  @Override
                  public Object parse(byte[] bytes) {
                    return Map.of();
                  }

                  @Override
                  public byte[] write(Object value) {
                    return "{}".getBytes(StandardCharsets.UTF_8);
                  }
                });
        NodeResult result = executor.execute(ctx);
        assertTrue(
            result instanceof NodeResult.Success,
            "execute() rejected valid case '" + name + "': " + result);
      }
    }
  }

  /** Minimal RFC 8259 JSON parser for reading test fixtures without adding dependencies. */
  private static final class MiniJsonParser {
    private final String src;
    private int pos;

    MiniJsonParser(String src) {
      this.src = src;
    }

    Object parseValue() {
      skipWs();
      char c = src.charAt(pos);
      return switch (c) {
        case '{' -> parseObject();
        case '[' -> parseArray();
        case '"' -> parseString();
        case 't' -> {
          pos += 4;
          yield Boolean.TRUE;
        }
        case 'f' -> {
          pos += 5;
          yield Boolean.FALSE;
        }
        case 'n' -> {
          pos += 4;
          yield null;
        }
        default -> parseNumber();
      };
    }

    private Map<String, Object> parseObject() {
      pos++; // '{'
      skipWs();
      Map<String, Object> map = new LinkedHashMap<>();
      if (src.charAt(pos) == '}') {
        pos++;
        return map;
      }
      while (true) {
        skipWs();
        String key = parseString();
        skipWs();
        pos++; // ':'
        Object val = parseValue();
        map.put(key, val);
        skipWs();
        char c = src.charAt(pos++);
        if (c == '}') {
          return map;
        }
      }
    }

    private List<Object> parseArray() {
      pos++; // '['
      skipWs();
      List<Object> list = new ArrayList<>();
      if (src.charAt(pos) == ']') {
        pos++;
        return list;
      }
      while (true) {
        list.add(parseValue());
        skipWs();
        char c = src.charAt(pos++);
        if (c == ']') {
          return list;
        }
      }
    }

    private String parseString() {
      pos++; // '"'
      StringBuilder sb = new StringBuilder();
      while (pos < src.length()) {
        char c = src.charAt(pos++);
        if (c == '"') {
          return sb.toString();
        }
        if (c == '\\') {
          char esc = src.charAt(pos++);
          switch (esc) {
            case '"', '\\', '/' -> sb.append(esc);
            case 'n' -> sb.append('\n');
            case 'r' -> sb.append('\r');
            case 't' -> sb.append('\t');
            default -> sb.append(esc);
          }
        } else {
          sb.append(c);
        }
      }
      throw new IllegalArgumentException("Unterminated string");
    }

    private Number parseNumber() {
      int start = pos;
      if (src.charAt(pos) == '-') {
        pos++;
      }
      while (pos < src.length() && Character.isDigit(src.charAt(pos))) {
        pos++;
      }
      boolean isFloat = false;
      if (pos < src.length() && src.charAt(pos) == '.') {
        isFloat = true;
        pos++;
        while (pos < src.length() && Character.isDigit(src.charAt(pos))) {
          pos++;
        }
      }
      String token = src.substring(start, pos);
      return isFloat ? Double.parseDouble(token) : Long.parseLong(token);
    }

    private void skipWs() {
      while (pos < src.length() && Character.isWhitespace(src.charAt(pos))) {
        pos++;
      }
    }
  }
}
