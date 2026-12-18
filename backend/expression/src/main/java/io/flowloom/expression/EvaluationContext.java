package io.flowloom.expression;

import java.time.Clock;
import java.util.EnumMap;
import java.util.Map;
import java.util.Objects;

public final class EvaluationContext {

  private final Map<Root, Object> roots;
  private final Clock clock;
  private final FunctionRegistry functions;
  private final EvaluationLimits limits;

  private EvaluationContext(
      Map<Root, Object> roots, Clock clock, FunctionRegistry functions, EvaluationLimits limits) {
    this.roots = roots;
    this.clock = clock;
    this.functions = functions;
    this.limits = limits;
  }

  public static Builder builder() {
    return new Builder();
  }

  public static EvaluationContext empty() {
    return builder().build();
  }

  public Object root(Root root) {
    Objects.requireNonNull(root, "root must not be null");
    return roots.get(root);
  }

  public Clock clock() {
    return clock;
  }

  public FunctionRegistry functions() {
    return functions;
  }

  public EvaluationLimits limits() {
    return limits;
  }

  public static final class Builder {
    private final EnumMap<Root, Object> roots = new EnumMap<>(Root.class);
    private Clock clock = Clock.systemUTC();
    private FunctionRegistry functions = FunctionRegistry.EMPTY;
    private EvaluationLimits limits = EvaluationLimits.DEFAULT;

    private Builder() {}

    public Builder root(Root root, Object value) {
      Objects.requireNonNull(root, "root must not be null");
      if (value == null) {
        roots.remove(root);
      } else {
        roots.put(root, value);
      }
      return this;
    }

    public Builder json(Object value) {
      return root(Root.JSON, value);
    }

    public Builder node(Object value) {
      return root(Root.NODE, value);
    }

    public Builder trigger(Object value) {
      return root(Root.TRIGGER, value);
    }

    public Builder run(Object value) {
      return root(Root.RUN, value);
    }

    public Builder env(Object value) {
      return root(Root.ENV, value);
    }

    public Builder vars(Object value) {
      return root(Root.VARS, value);
    }

    public Builder clock(Clock clock) {
      this.clock = Objects.requireNonNull(clock, "clock must not be null");
      return this;
    }

    public Builder functions(FunctionRegistry functions) {
      this.functions = Objects.requireNonNull(functions, "functions must not be null");
      return this;
    }

    public Builder limits(EvaluationLimits limits) {
      this.limits = Objects.requireNonNull(limits, "limits must not be null");
      return this;
    }

    public EvaluationContext build() {
      return new EvaluationContext(new EnumMap<>(roots), clock, functions, limits);
    }
  }
}
