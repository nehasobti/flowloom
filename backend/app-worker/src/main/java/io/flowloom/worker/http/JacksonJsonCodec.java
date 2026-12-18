package io.flowloom.worker.http;

import io.flowloom.node.JsonCodec;
import io.flowloom.persistence.run.JsonMapCodec;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Objects;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

public final class JacksonJsonCodec implements JsonCodec {

  private final ObjectMapper objectMapper;

  public JacksonJsonCodec(ObjectMapper objectMapper) {
    this.objectMapper = Objects.requireNonNull(objectMapper, "objectMapper must not be null");
  }

  @Override
  public Object parse(byte[] bytes) {
    Objects.requireNonNull(bytes, "bytes must not be null");
    try {
      JsonNode node = objectMapper.readTree(bytes);
      return toJavaValue(node);
    } catch (JacksonException ex) {
      throw new IllegalArgumentException("Invalid JSON", ex);
    }
  }

  @Override
  public byte[] write(Object value) {
    try {
      return objectMapper.writeValueAsBytes(value);
    } catch (JacksonException ex) {
      throw new IllegalArgumentException("Could not serialize value to JSON", ex);
    }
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
      return JsonMapCodec.fromJsonNode(node);
    }
    return node.asString();
  }
}
