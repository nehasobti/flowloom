package io.flowloom.expression;

import java.util.EnumSet;
import java.util.Objects;
import java.util.Set;

public record ParamSpec(
    String name, Set<ValueType> types, boolean optional, boolean variadic, int lambdaParams) {

  public ParamSpec {
    Objects.requireNonNull(name, "name must not be null");
    if (name.isBlank()) {
      throw new IllegalArgumentException("name must not be blank");
    }
    Objects.requireNonNull(types, "types must not be null");
    if (types.isEmpty()) {
      throw new IllegalArgumentException("types must not be empty");
    }
    types = Set.copyOf(types);
    if (lambdaParams < 0) {
      throw new IllegalArgumentException("lambdaParams must be >= 0");
    }
    if (types.contains(ValueType.LAMBDA) && lambdaParams == 0) {
      throw new IllegalArgumentException("lambda parameter must declare lambdaParams >= 1");
    }
    if (!types.contains(ValueType.LAMBDA) && lambdaParams > 0) {
      throw new IllegalArgumentException("non-lambda parameter must declare lambdaParams == 0");
    }
  }

  public static ParamSpec required(String name, ValueType first, ValueType... rest) {
    return new ParamSpec(name, EnumSet.of(first, rest), false, false, 0);
  }

  public static ParamSpec optional(String name, ValueType first, ValueType... rest) {
    return new ParamSpec(name, EnumSet.of(first, rest), true, false, 0);
  }

  public static ParamSpec variadic(String name, ValueType first, ValueType... rest) {
    return new ParamSpec(name, EnumSet.of(first, rest), true, true, 0);
  }

  public static ParamSpec lambda(String name, int lambdaParams) {
    return new ParamSpec(name, EnumSet.of(ValueType.LAMBDA), false, false, lambdaParams);
  }
}
