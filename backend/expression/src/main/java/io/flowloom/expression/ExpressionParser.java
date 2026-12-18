package io.flowloom.expression;

import io.flowloom.expression.internal.AntlrExpressionEngine;
import io.flowloom.expression.internal.LineIndex;
import java.util.List;

/** Parses a bare Flowloom expression (without surrounding {@code {{ }}} delimiters). */
public final class ExpressionParser {

  private ExpressionParser() {}

  public static ParseResult<Expr> parse(String input) {
    if (input == null) {
      return ParseResult.failure(
          List.of(
              new ExpressionError(
                  ExpressionErrorCode.SYNTAX_ERROR,
                  "Input must not be null",
                  new Span(0, 0, 1, 1))));
    }
    LineIndex lineIndex = new LineIndex(input);
    return AntlrExpressionEngine.parse(input, 0, lineIndex);
  }
}
