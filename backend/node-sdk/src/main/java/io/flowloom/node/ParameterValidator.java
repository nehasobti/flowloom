package io.flowloom.node;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/** Validates a node's parameter map against its {@link ParameterSchema}. */
public final class ParameterValidator {

  private ParameterValidator() {}

  public static List<ParameterProblem> validate(
      ParameterSchema schema, Map<String, Object> parameters) {
    Objects.requireNonNull(schema, "schema");
    Map<String, Object> params = parameters == null ? Map.of() : parameters;

    Map<String, ParameterField> fieldsByKey = new LinkedHashMap<>();
    for (ParameterField field : schema.fields()) {
      fieldsByKey.put(field.key(), field);
    }

    List<ParameterProblem> problems = new ArrayList<>();
    for (ParameterField field : schema.fields()) {
      String message = validateField(field, params, fieldsByKey);
      if (message != null) {
        problems.add(new ParameterProblem(field.key(), message));
      }
    }
    return Collections.unmodifiableList(problems);
  }

  private static String validateField(
      ParameterField field, Map<String, Object> params, Map<String, ParameterField> fieldsByKey) {
    boolean visible = matchesCondition(field.visibleWhen(), params, fieldsByKey);
    Object value = params.get(field.key());

    if (!visible) {
      if (value != null && field instanceof ParameterField.JsonField jsonField) {
        return jsonField.hiddenValueMessage();
      }
      return null;
    }

    return switch (field) {
      case ParameterField.TextField text -> validateText(text, value);
      case ParameterField.SelectField select -> validateSelect(select, value);
      case ParameterField.KeyValueField kv -> validateKeyValue(kv, value);
      case ParameterField.JsonField json -> validateJson(json, value);
      case ParameterField.DurationField duration -> validateDuration(duration, value);
      case ParameterField.BooleanField bool -> validateBoolean(bool, value);
      case ParameterField.TypedMapField typedMap -> validateTypedMap(typedMap, value);
      case ParameterField.TypedValueField typedValue ->
          validateTypedValue(typedValue, value, params, fieldsByKey);
    };
  }

  private static boolean matchesCondition(
      ParameterField.VisibleWhen condition,
      Map<String, Object> params,
      Map<String, ParameterField> fieldsByKey) {
    if (condition == null) {
      return true;
    }
    ParameterField controller = fieldsByKey.get(condition.field());
    Object raw = params.get(condition.field());
    String effective = resolveControllingValue(controller, raw);
    if (effective == null) {
      return false;
    }
    if (controller instanceof ParameterField.SelectField select && select.caseInsensitive()) {
      String normalized = effective.trim().toUpperCase(Locale.ROOT);
      for (String allowed : condition.values()) {
        if (allowed.toUpperCase(Locale.ROOT).equals(normalized)) {
          return true;
        }
      }
      return false;
    }
    return condition.values().contains(effective);
  }

  private static String resolveControllingValue(ParameterField controller, Object raw) {
    if (raw instanceof String s) {
      return s;
    }
    if (raw == null) {
      if (controller instanceof ParameterField.SelectField select) {
        return select.defaultValue();
      }
      if (controller instanceof ParameterField.TextField text) {
        return text.defaultValue();
      }
    }
    return null;
  }

  private static String validateText(ParameterField.TextField field, Object value) {
    if (value == null) {
      return field.required() ? field.requiredMessage() : null;
    }
    if (!(value instanceof String raw)) {
      return field.required()
          ? field.requiredMessage()
          : (field.invalidFormatMessage() != null ? field.invalidFormatMessage() : "Invalid value");
    }
    if (raw.trim().isEmpty()) {
      return field.required() ? field.requiredMessage() : null;
    }
    if (field.expressions() && raw.contains("{{")) {
      return null;
    }
    if (field.format() == ParameterField.TextFormat.URL) {
      return validateHttpUrl(raw.trim(), field);
    }
    if (field.format() == ParameterField.TextFormat.FIELD_PATH) {
      String[] segments = raw.split("\\.", -1);
      for (String segment : segments) {
        if (segment.isEmpty()) {
          return field.invalidFormatMessage();
        }
      }
    }
    return null;
  }

  private static String validateHttpUrl(String trimmed, ParameterField.TextField field) {
    URI uri;
    try {
      uri = new URI(trimmed);
    } catch (URISyntaxException ex) {
      return field.invalidFormatMessage();
    }
    String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
    if (!uri.isAbsolute()
        || (!"http".equals(scheme) && !"https".equals(scheme))
        || uri.getHost() == null
        || uri.getHost().isBlank()) {
      return field.invalidFormatMessage();
    }
    if (uri.getRawUserInfo() != null) {
      return field.userInfoMessage();
    }
    return null;
  }

  private static String validateSelect(ParameterField.SelectField field, Object value) {
    if (value == null) {
      return field.required() ? field.invalidMessage() : null;
    }
    if (!(value instanceof String raw)) {
      return field.invalidMessage();
    }
    if (field.caseInsensitive()) {
      String normalized = raw.trim().toUpperCase(Locale.ROOT);
      for (ParameterField.SelectOption option : field.options()) {
        if (option.value().toUpperCase(Locale.ROOT).equals(normalized)) {
          return null;
        }
      }
      return field.invalidMessage();
    }
    for (ParameterField.SelectOption option : field.options()) {
      if (option.value().equals(raw)) {
        return null;
      }
    }
    return field.invalidMessage();
  }

  private static String validateKeyValue(ParameterField.KeyValueField field, Object value) {
    if (value == null) {
      return field.required() ? field.invalidTypeMessage() : null;
    }
    if (!(value instanceof Map<?, ?> map)) {
      return field.invalidTypeMessage();
    }
    for (Map.Entry<?, ?> entry : map.entrySet()) {
      if (!(entry.getKey() instanceof String key) || key.trim().isEmpty()) {
        return field.emptyKeyMessage();
      }
      Object val = entry.getValue();
      if (!isAllowedKeyValue(val, field)) {
        return field.invalidValueMessage();
      }
    }
    return null;
  }

  private static boolean isAllowedKeyValue(Object val, ParameterField.KeyValueField field) {
    if (val instanceof String s) {
      if (field.expressions() && s.contains("{{")) {
        return true;
      }
      return field.allowedValueTypes().contains(ParameterField.KeyValueType.STRING);
    }
    if (val instanceof Number n) {
      return field.allowedValueTypes().contains(ParameterField.KeyValueType.NUMBER)
          && Double.isFinite(n.doubleValue());
    }
    if (val instanceof Boolean) {
      return field.allowedValueTypes().contains(ParameterField.KeyValueType.BOOLEAN);
    }
    return false;
  }

  private static String validateJson(ParameterField.JsonField field, Object value) {
    if (value == null) {
      return field.required() ? field.invalidJsonMessage() : null;
    }
    return null;
  }

  private static String validateDuration(ParameterField.DurationField field, Object value) {
    if (value == null) {
      return field.required() ? field.invalidMessage() : null;
    }
    if (!(value instanceof Number n) || !isIntegral(n)) {
      return field.invalidMessage();
    }
    long ms = n.longValue();
    if (ms < field.minMs() || ms > field.maxMs()) {
      return field.invalidMessage();
    }
    return null;
  }

  private static String validateBoolean(ParameterField.BooleanField field, Object value) {
    if (value == null) {
      return field.required() ? field.invalidMessage() : null;
    }
    return value instanceof Boolean ? null : field.invalidMessage();
  }

  private static String validateTypedMap(ParameterField.TypedMapField field, Object value) {
    if (value == null) {
      return field.required() ? field.emptyMapMessage() : null;
    }
    if (!(value instanceof Map<?, ?> map)) {
      return field.emptyMapMessage();
    }
    if (map.isEmpty()) {
      return field.required() ? field.emptyMapMessage() : null;
    }
    Set<String> seenKeys = new HashSet<>();
    for (Map.Entry<?, ?> entry : map.entrySet()) {
      if (!(entry.getKey() instanceof String rawKey)) {
        return field.emptyKeyMessage();
      }
      String trimmedKey = rawKey.trim();
      if (trimmedKey.isEmpty()) {
        return field.emptyKeyMessage();
      }
      if (!seenKeys.add(trimmedKey)) {
        return field.duplicateKeyMessage();
      }
    }
    return null;
  }

  private static String validateTypedValue(
      ParameterField.TypedValueField field,
      Object value,
      Map<String, Object> params,
      Map<String, ParameterField> fieldsByKey) {
    if (value == null) {
      return field.required() ? field.requiredMessage() : null;
    }
    if (value instanceof String s && field.expressions() && s.contains("{{")) {
      return null;
    }
    boolean mustBeNumber =
        field.numberWhen() != null && matchesCondition(field.numberWhen(), params, fieldsByKey);
    if (mustBeNumber) {
      if (!(value instanceof Number n) || !Double.isFinite(n.doubleValue())) {
        return field.invalidNumberMessage();
      }
    }
    return null;
  }

  private static boolean isIntegral(Number n) {
    if (n instanceof Integer || n instanceof Long || n instanceof Short || n instanceof Byte) {
      return true;
    }
    double d = n.doubleValue();
    return Double.isFinite(d) && d == Math.rint(d);
  }
}
