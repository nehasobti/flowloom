package io.flowloom.persistence.run;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

public final class JsonMapCodec {

  private final ObjectMapper objectMapper;

  public JsonMapCodec() {
    this(JsonMapper.builder().build());
  }

  public JsonMapCodec(ObjectMapper objectMapper) {
    this.objectMapper = Objects.requireNonNull(objectMapper, "objectMapper must not be null");
  }

  public String toJson(Map<String, Object> map) {
    Objects.requireNonNull(map, "map must not be null");
    ObjectNode obj = objectMapper.createObjectNode();
    for (Map.Entry<String, Object> entry : map.entrySet()) {
      obj.set(entry.getKey(), objectMapper.valueToTree(entry.getValue()));
    }
    return objectMapper.writeValueAsString(obj);
  }

  public Map<String, Object> fromJson(String json) {
    if (json == null) {
      return null;
    }
    JsonNode root = objectMapper.readTree(json);
    if (root == null || root.isNull()) {
      return null;
    }
    return fromJsonNode(root);
  }

  public static Map<String, Object> fromJsonNode(JsonNode node) {
    if (node == null || !node.isObject()) {
      throw new IllegalArgumentException("Expected a JSON object");
    }
    Map<String, Object> result = new LinkedHashMap<>();
    for (Map.Entry<String, JsonNode> entry : node.properties()) {
      result.put(entry.getKey(), toJavaValue(entry.getValue()));
    }
    return Collections.unmodifiableMap(result);
  }

  private static Object toJavaValue(JsonNode node) {
    if (node == null || node.isNull()) {
      return null;
    }
    if (node.isString()) {
      return node.asString();
    }
    if (node.isBoolean()) {
      return node.asBoolean();
    }
    if (node.isIntegralNumber()) {
      if (node.canConvertToLong()) {
        return node.longValue();
      }
      return node.decimalValue();
    }
    if (node.isFloatingPointNumber()) {
      return node.decimalValue();
    }
    if (node.isArray()) {
      List<Object> list = new ArrayList<>(node.size());
      for (JsonNode item : node) {
        list.add(toJavaValue(item));
      }
      return Collections.unmodifiableList(list);
    }
    if (node.isObject()) {
      return fromJsonNode(node);
    }
    return node.asString();
  }
}
