package io.flowloom.expression.internal;

import io.flowloom.expression.EvaluationError;
import io.flowloom.expression.EvaluationErrorCode;
import io.flowloom.expression.Span;

final class EvalAbortException extends RuntimeException {

  private static final long serialVersionUID = 1L;
  private final transient EvaluationError error;

  EvalAbortException(EvaluationError error) {
    super(error.message());
    this.error = error;
  }

  EvalAbortException(EvaluationErrorCode code, String message, Span span) {
    this(new EvaluationError(code, message, span));
  }

  EvaluationError error() {
    return error;
  }
}
