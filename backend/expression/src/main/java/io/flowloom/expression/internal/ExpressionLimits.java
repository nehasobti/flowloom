package io.flowloom.expression.internal;

import io.flowloom.expression.ExpressionError;
import io.flowloom.expression.ExpressionErrorCode;
import java.util.Optional;

public final class ExpressionLimits {

  public static final int MAX_TEMPLATE_LENGTH = 10_000;
  public static final int MAX_EXPRESSION_LENGTH = 2_000;
  public static final int MAX_EXPRESSIONS_PER_TEMPLATE = 100;
  public static final int MAX_BRACKET_NESTING = 64;
  public static final int MAX_AST_DEPTH = 200;

  private ExpressionLimits() {}

  /**
   * Scans an expression before ANTLR runs to reject excessive bracket/paren/brace nesting without
   * risking deep parser recursion.
   */
  public static Optional<ExpressionError> checkBracketNesting(
      String exprText, int baseOffset, LineIndex lineIndex) {
    int depth = 0;
    char quote = 0;
    for (int i = 0; i < exprText.length(); i++) {
      char c = exprText.charAt(i);
      if (quote != 0) {
        if (c == '\\' && i + 1 < exprText.length()) {
          i++;
        } else if (c == quote || c == '\n' || c == '\r') {
          quote = 0;
        }
        continue;
      }
      if (c == '"' || c == '\'') {
        quote = c;
      } else if (c == '(' || c == '[' || c == '{') {
        depth++;
        if (depth > MAX_BRACKET_NESTING) {
          return Optional.of(
              new ExpressionError(
                  ExpressionErrorCode.TOO_DEEP,
                  "Expression nesting exceeds maximum depth of " + MAX_BRACKET_NESTING,
                  lineIndex.span(baseOffset + i, baseOffset + i + 1)));
        }
      } else if (c == ')' || c == ']' || c == '}') {
        if (depth > 0) {
          depth--;
        }
      }
    }
    return Optional.empty();
  }
}
