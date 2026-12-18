package io.flowloom.expression.functions;

import io.flowloom.expression.ExpressionFunction;
import io.flowloom.expression.FunctionRegistry;
import java.util.ArrayList;
import java.util.List;

/** Provides the full immutable standard library of Flowloom expression functions. */
public final class StandardFunctions {

  private static final FunctionRegistry REGISTRY = buildRegistry();

  private StandardFunctions() {}

  public static FunctionRegistry registry() {
    return REGISTRY;
  }

  private static FunctionRegistry buildRegistry() {
    List<ExpressionFunction> all = new ArrayList<>();
    all.addAll(StringFunctions.all());
    all.addAll(NumberFunctions.all());
    all.addAll(DateFunctions.all());
    all.addAll(ArrayFunctions.all());
    all.addAll(ObjectFunctions.all());
    all.addAll(JsonAndUtilFunctions.all());
    return FunctionRegistry.of(all);
  }
}
