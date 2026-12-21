package io.flowloom.expression.types;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;

/** Static types of roots available when checking expressions for a workflow step. */
public record TypeEnvironment(Type json, Map<String, Type> nodeOutputsByName, Type trigger) {

  public static final Type RUN_TYPE =
      Type.closedObj(Map.of("id", Type.str(), "startedAt", Type.str()));
  public static final Type EMPTY_CLOSED_OBJ = Type.closedObj(Map.of());

  public TypeEnvironment {
    Objects.requireNonNull(json, "json must not be null");
    Objects.requireNonNull(nodeOutputsByName, "nodeOutputsByName must not be null");
    Objects.requireNonNull(trigger, "trigger must not be null");
    Map<String, Type> copy = new LinkedHashMap<>(nodeOutputsByName.size());
    for (Map.Entry<String, Type> entry : nodeOutputsByName.entrySet()) {
      copy.put(
          Objects.requireNonNull(entry.getKey(), "step name must not be null"),
          Objects.requireNonNull(entry.getValue(), "step output type must not be null"));
    }
    nodeOutputsByName = Collections.unmodifiableMap(copy);
  }

  public static TypeEnvironment empty() {
    return new TypeEnvironment(Type.any(), Map.of(), Type.any());
  }
}
