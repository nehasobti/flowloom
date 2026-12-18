package io.flowloom.expression;

import java.time.Clock;

/** Runtime context passed to {@link ExpressionFunction#call} for step and size accounting. */
public interface CallContext {

  void chargeSteps(int steps);

  void checkStringLength(int length);

  void checkArrayLength(int length);

  void checkObjectEntries(int size);

  EvaluationLimits limits();

  Clock clock();
}
