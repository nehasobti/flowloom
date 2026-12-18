package io.flowloom.expression;

import java.util.List;
import java.util.Objects;
import java.util.Set;

public record FunctionSignature(
    String name,
    FunctionCategory category,
    List<ParamSpec> params,
    Set<ValueType> returns,
    String description,
    String example,
    String exampleResult) {

  public FunctionSignature {
    Objects.requireNonNull(name, "name must not be null");
    if (name.isBlank()) {
      throw new IllegalArgumentException("name must not be blank");
    }
    Objects.requireNonNull(category, "category must not be null");
    params = List.copyOf(Objects.requireNonNull(params, "params must not be null"));
    returns = Set.copyOf(Objects.requireNonNull(returns, "returns must not be null"));
    if (returns.isEmpty()) {
      throw new IllegalArgumentException("returns must not be empty");
    }
    Objects.requireNonNull(description, "description must not be null");
    Objects.requireNonNull(example, "example must not be null");
    Objects.requireNonNull(exampleResult, "exampleResult must not be null");

    boolean seenOptional = false;
    for (int i = 0; i < params.size(); i++) {
      ParamSpec p = params.get(i);
      if (p.variadic() && i != params.size() - 1) {
        throw new IllegalArgumentException("Variadic parameter must be last in " + name);
      }
      if (p.optional()) {
        seenOptional = true;
      } else if (seenOptional) {
        throw new IllegalArgumentException(
            "Required parameter '" + p.name() + "' cannot follow an optional parameter in " + name);
      }
    }
  }

  public int minArgs() {
    int count = 0;
    for (ParamSpec p : params) {
      if (!p.optional() && !p.variadic()) {
        count++;
      }
    }
    return count;
  }

  public int maxArgs() {
    if (!params.isEmpty() && params.getLast().variadic()) {
      return Integer.MAX_VALUE;
    }
    return params.size();
  }

  public boolean isLambdaArg(int index) {
    if (index < 0 || params.isEmpty()) {
      return false;
    }
    if (index < params.size()) {
      return params.get(index).types().contains(ValueType.LAMBDA);
    }
    ParamSpec last = params.getLast();
    return last.variadic() && last.types().contains(ValueType.LAMBDA);
  }
}
