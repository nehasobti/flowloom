package io.flowloom.expression;

import java.util.List;

/** Built-in or custom function callable from Flowloom expressions. */
public interface ExpressionFunction {

  String name();

  int minArgs();

  int maxArgs();

  default boolean isLambdaArg(int index) {
    return false;
  }

  Object call(List<Object> args, CallContext ctx);
}
