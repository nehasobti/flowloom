package io.flowloom.api.node;

import io.flowloom.node.ParameterField;
import io.flowloom.node.ParameterSchema;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Serializes a {@link ParameterSchema} into a JSON Schema (draft 2020-12) document with Flowloom UI
 * metadata grouped under {@code x-flowloom}.
 */
public final class ParameterSchemaJson {

  public static final String DRAFT_2020_12 = "https://json-schema.org/draft/2020-12/schema";

  private ParameterSchemaJson() {}

  public static Map<String, Object> toJson(ParameterSchema schema) {
    if (schema == null) {
      return null;
    }

    Map<String, Object> root = new LinkedHashMap<>();
    root.put("$schema", DRAFT_2020_12);
    root.put("type", "object");

    Map<String, Object> properties = new LinkedHashMap<>();
    List<String> required = new ArrayList<>();
    List<String> order = new ArrayList<>();

    for (ParameterField field : schema.fields()) {
      order.add(field.key());
      if (field.required()) {
        required.add(field.key());
      }
      properties.put(field.key(), fieldToJson(field));
    }

    root.put("properties", Collections.unmodifiableMap(properties));
    if (!required.isEmpty()) {
      root.put("required", List.copyOf(required));
    }
    root.put("additionalProperties", true);

    Map<String, Object> ext = new LinkedHashMap<>();
    ext.put("order", List.copyOf(order));
    if (schema.note() != null) {
      ext.put("note", schema.note());
    }
    root.put("x-flowloom", Collections.unmodifiableMap(ext));

    return Collections.unmodifiableMap(root);
  }

  private static Map<String, Object> fieldToJson(ParameterField field) {
    Map<String, Object> prop = new LinkedHashMap<>();
    Map<String, Object> ext = new LinkedHashMap<>();

    switch (field) {
      case ParameterField.TextField text -> {
        prop.put("type", "string");
        prop.put("title", text.label());
        if (text.defaultValue() != null) {
          prop.put("default", text.defaultValue());
        }
        ext.put("widget", "text");
        if (text.format() == ParameterField.TextFormat.URL) {
          ext.put("format", "url");
        }
        if (text.placeholder() != null) {
          ext.put("placeholder", text.placeholder());
        }
        ext.put("expressions", text.expressions());
        Map<String, Object> messages = new LinkedHashMap<>();
        if (text.requiredMessage() != null) {
          messages.put("required", text.requiredMessage());
        }
        if (text.invalidFormatMessage() != null) {
          messages.put("invalidFormat", text.invalidFormatMessage());
        }
        if (text.userInfoMessage() != null) {
          messages.put("userInfo", text.userInfoMessage());
        }
        if (!messages.isEmpty()) {
          ext.put("messages", Collections.unmodifiableMap(messages));
        }
      }
      case ParameterField.SelectField select -> {
        prop.put("type", "string");
        prop.put("title", select.label());
        prop.put("enum", select.options());
        if (select.defaultValue() != null) {
          prop.put("default", select.defaultValue());
        }
        ext.put("widget", "select");
        ext.put("caseInsensitive", select.caseInsensitive());
        ext.put("expressions", false);
        ext.put("messages", Map.of("invalid", select.invalidMessage()));
      }
      case ParameterField.KeyValueField kv -> {
        prop.put("type", "object");
        prop.put("title", kv.label());
        prop.put("additionalProperties", keyValueAdditionalProperties(kv));
        ext.put("widget", "keyValue");
        ext.put("expressions", kv.expressions());
        Map<String, Object> labels = new LinkedHashMap<>();
        labels.put("row", kv.rowLabel());
        labels.put("addButton", kv.addButtonLabel());
        ext.put("labels", Collections.unmodifiableMap(labels));
        Map<String, Object> messages = new LinkedHashMap<>();
        messages.put("invalidType", kv.invalidTypeMessage());
        messages.put("emptyKey", kv.emptyKeyMessage());
        messages.put("duplicateKey", kv.duplicateKeyMessage());
        messages.put("invalidValue", kv.invalidValueMessage());
        ext.put("messages", Collections.unmodifiableMap(messages));
      }
      case ParameterField.JsonField json -> {
        prop.put("title", json.label());
        ext.put("widget", "json");
        if (json.placeholder() != null) {
          ext.put("placeholder", json.placeholder());
        }
        ext.put("expressions", json.expressions());
        Map<String, Object> messages = new LinkedHashMap<>();
        messages.put("invalidJson", json.invalidJsonMessage());
        if (json.hiddenValueMessage() != null) {
          messages.put("hiddenValue", json.hiddenValueMessage());
        }
        ext.put("messages", Collections.unmodifiableMap(messages));
      }
      case ParameterField.DurationField duration -> {
        prop.put("type", "integer");
        prop.put("title", duration.label());
        prop.put("default", duration.defaultMs());
        prop.put("minimum", duration.minMs());
        prop.put("maximum", duration.maxMs());
        ext.put("widget", "duration");
        ext.put("unit", "seconds");
        ext.put("displayMin", duration.displayMinSeconds());
        ext.put("displayMax", duration.displayMaxSeconds());
        ext.put("expressions", false);
        Map<String, Object> messages = new LinkedHashMap<>();
        messages.put("invalid", duration.invalidMessage());
        messages.put("inputError", duration.inputErrorMessage());
        ext.put("messages", Collections.unmodifiableMap(messages));
      }
      case ParameterField.BooleanField bool -> {
        prop.put("type", "boolean");
        prop.put("title", bool.label());
        prop.put("default", bool.defaultValue());
        ext.put("widget", "boolean");
        ext.put("expressions", false);
        ext.put("messages", Map.of("invalid", bool.invalidMessage()));
      }
    }

    if (field.visibleWhen() != null) {
      Map<String, Object> vw = new LinkedHashMap<>();
      vw.put("field", field.visibleWhen().field());
      vw.put("values", field.visibleWhen().values());
      ext.put("visibleWhen", Collections.unmodifiableMap(vw));
    }

    prop.put("x-flowloom", Collections.unmodifiableMap(ext));
    return Collections.unmodifiableMap(prop);
  }

  private static Map<String, Object> keyValueAdditionalProperties(ParameterField.KeyValueField kv) {
    List<String> types = new ArrayList<>();
    if (kv.allowedValueTypes().contains(ParameterField.KeyValueType.STRING)) {
      types.add("string");
    }
    if (kv.allowedValueTypes().contains(ParameterField.KeyValueType.NUMBER)) {
      types.add("number");
    }
    if (kv.allowedValueTypes().contains(ParameterField.KeyValueType.BOOLEAN)) {
      types.add("boolean");
    }
    if (types.size() == 1) {
      return Map.of("type", types.getFirst());
    }
    return Map.of("type", List.copyOf(types));
  }
}
