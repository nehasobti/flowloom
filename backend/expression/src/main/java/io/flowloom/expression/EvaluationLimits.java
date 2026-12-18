package io.flowloom.expression;

public record EvaluationLimits(
    int maxSteps, int maxStringLength, int maxArrayLength, int maxObjectEntries) {

  public static final EvaluationLimits DEFAULT =
      new EvaluationLimits(100_000, 1_000_000, 100_000, 10_000);

  public EvaluationLimits {
    if (maxSteps <= 0) {
      throw new IllegalArgumentException("maxSteps must be > 0");
    }
    if (maxStringLength <= 0) {
      throw new IllegalArgumentException("maxStringLength must be > 0");
    }
    if (maxArrayLength <= 0) {
      throw new IllegalArgumentException("maxArrayLength must be > 0");
    }
    if (maxObjectEntries <= 0) {
      throw new IllegalArgumentException("maxObjectEntries must be > 0");
    }
  }
}
