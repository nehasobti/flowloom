package io.flowloom.expression;

import io.flowloom.expression.internal.TreeEvaluator;
import java.util.Objects;

/** Evaluates parsed Flowloom expressions and templates within strict step and size limits. */
public final class Evaluator {

  private Evaluator() {}

  public static EvalResult evaluate(Expr expr, EvaluationContext context) {
    Objects.requireNonNull(expr, "expr must not be null");
    Objects.requireNonNull(context, "context must not be null");
    return TreeEvaluator.evaluate(expr, null, context);
  }

  public static EvalResult evaluate(Expr expr, String source, EvaluationContext context) {
    Objects.requireNonNull(expr, "expr must not be null");
    Objects.requireNonNull(context, "context must not be null");
    return TreeEvaluator.evaluate(expr, source, context);
  }

  public static EvalResult render(Template template, EvaluationContext context) {
    Objects.requireNonNull(template, "template must not be null");
    Objects.requireNonNull(context, "context must not be null");
    return TreeEvaluator.render(template, context);
  }
}
