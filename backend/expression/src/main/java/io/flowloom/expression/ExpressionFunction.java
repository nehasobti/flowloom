package io.flowloom.expression;

import java.util.List;

/** Built-in or custom function callable from Flowloom expressions. */
public interface ExpressionFunction {

  FunctionSignature signature();

  default String name() {
    return signature().name();
  }

  default int minArgs() {
    return signature().minArgs();
  }

  default int maxArgs() {
    return signature().maxArgs();
  }

  default boolean isLambdaArg(int index) {
    return signature().isLambdaArg(index);
  }

  Object call(List<Object> args, CallContext ctx);
}
