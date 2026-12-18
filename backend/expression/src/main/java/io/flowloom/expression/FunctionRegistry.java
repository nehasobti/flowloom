package io.flowloom.expression;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

public final class FunctionRegistry {

  public static final FunctionRegistry EMPTY = of(List.of());

  private final Map<String, ExpressionFunction> functions;

  private FunctionRegistry(Map<String, ExpressionFunction> functions) {
    this.functions = functions;
  }

  public static FunctionRegistry of(List<ExpressionFunction> functions) {
    Objects.requireNonNull(functions, "functions must not be null");
    Map<String, ExpressionFunction> map = new LinkedHashMap<>();
    for (ExpressionFunction fn : functions) {
      Objects.requireNonNull(fn, "function must not be null");
      String name = fn.name();
      if (name == null || name.isBlank()) {
        throw new IllegalArgumentException("Function name must not be blank");
      }
      if (map.putIfAbsent(name, fn) != null) {
        throw new IllegalArgumentException("Duplicate function name: " + name);
      }
    }
    return new FunctionRegistry(Collections.unmodifiableMap(map));
  }

  public Optional<ExpressionFunction> find(String name) {
    if (name == null) {
      return Optional.empty();
    }
    return Optional.ofNullable(functions.get(name));
  }

  public Map<String, ExpressionFunction> asMap() {
    return functions;
  }
}
