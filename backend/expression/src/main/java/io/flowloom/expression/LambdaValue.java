package io.flowloom.expression;

/** Callable lambda passed as an argument to an {@link ExpressionFunction}. */
@FunctionalInterface
public interface LambdaValue {

  Object apply(Object... params);
}
