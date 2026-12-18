package io.flowloom.expression.internal;

import io.flowloom.expression.Expr;
import io.flowloom.expression.ExpressionError;
import io.flowloom.expression.ExpressionErrorCode;
import io.flowloom.expression.ParseResult;
import io.flowloom.expression.Segment;
import io.flowloom.expression.Span;
import io.flowloom.expression.Template;
import java.util.ArrayList;
import java.util.List;

/** Hand-written scanner for {@code {{ expr }}} templates with exact UTF-16 spans. */
public final class TemplateScanner {

  private TemplateScanner() {}

  public static ParseResult<Template> parse(String input) {
    if (input == null) {
      return ParseResult.failure(
          List.of(
              new ExpressionError(
                  ExpressionErrorCode.SYNTAX_ERROR,
                  "Input must not be null",
                  new Span(0, 0, 1, 1))));
    }

    LineIndex lineIndex = new LineIndex(input);
    if (input.length() > ExpressionLimits.MAX_TEMPLATE_LENGTH) {
      return ParseResult.failure(
          List.of(
              new ExpressionError(
                  ExpressionErrorCode.TOO_LONG,
                  "Template exceeds maximum length of "
                      + ExpressionLimits.MAX_TEMPLATE_LENGTH
                      + " characters",
                  lineIndex.span(ExpressionLimits.MAX_TEMPLATE_LENGTH, input.length()))));
    }

    List<Segment> segments = new ArrayList<>();
    List<ExpressionError> errors = new ArrayList<>();
    StringBuilder textBuf = new StringBuilder();
    int textStart = -1;
    int exprCount = 0;

    int i = 0;
    int len = input.length();
    while (i < len) {
      // Escaped \{{ -> literal "{{"
      if (input.charAt(i) == '\\'
          && i + 2 < len
          && input.charAt(i + 1) == '{'
          && input.charAt(i + 2) == '{') {
        if (textStart < 0) {
          textStart = i;
        }
        textBuf.append("{{");
        i += 3;
        continue;
      }

      // Expression start {{
      if (input.charAt(i) == '{' && i + 1 < len && input.charAt(i + 1) == '{') {
        if (!textBuf.isEmpty()) {
          segments.add(new Segment.TextSegment(textBuf.toString(), lineIndex.span(textStart, i)));
          textBuf.setLength(0);
          textStart = -1;
        }

        exprCount++;
        if (exprCount > ExpressionLimits.MAX_EXPRESSIONS_PER_TEMPLATE) {
          errors.add(
              new ExpressionError(
                  ExpressionErrorCode.TOO_MANY_EXPRESSIONS,
                  "Template exceeds maximum of "
                      + ExpressionLimits.MAX_EXPRESSIONS_PER_TEMPLATE
                      + " expressions",
                  lineIndex.span(i, i + 2)));
          break;
        }

        int closeIdx = findClosingBraces(input, i + 2);
        if (closeIdx < 0) {
          errors.add(
              new ExpressionError(
                  ExpressionErrorCode.UNCLOSED_EXPRESSION,
                  "Missing closing '}}'",
                  lineIndex.span(i, i + 2)));
          break;
        }

        String rawExpr = input.substring(i + 2, closeIdx);
        Span exprSpan = lineIndex.span(i, closeIdx + 2);
        if (rawExpr.isBlank()) {
          errors.add(
              new ExpressionError(
                  ExpressionErrorCode.EMPTY_EXPRESSION, "Expression cannot be empty", exprSpan));
        } else {
          ParseResult<Expr> parsed = AntlrExpressionEngine.parse(rawExpr, i + 2, lineIndex);
          if (parsed.isOk()) {
            segments.add(new Segment.ExpressionSegment(rawExpr, parsed.value(), exprSpan));
          } else {
            errors.addAll(parsed.errors());
          }
        }
        i = closeIdx + 2;
        continue;
      }

      if (textStart < 0) {
        textStart = i;
      }
      textBuf.append(input.charAt(i));
      i++;
    }

    if (!textBuf.isEmpty()) {
      segments.add(new Segment.TextSegment(textBuf.toString(), lineIndex.span(textStart, len)));
    }

    if (!errors.isEmpty()) {
      return ParseResult.failure(errors);
    }
    return ParseResult.ok(new Template(segments));
  }

  /**
   * Finds the index of the closing {@code }}}, skipping over single-quoted and double-quoted string
   * literals and tracking nested {@code { ... }} object braces so nested object literals do not
   * close the expression prematurely.
   */
  private static int findClosingBraces(String input, int from) {
    int len = input.length();
    char quote = 0;
    int braceDepth = 0;
    for (int i = from; i < len; i++) {
      char c = input.charAt(i);
      if (quote != 0) {
        if (c == '\\' && i + 1 < len) {
          i++;
        } else if (c == quote || c == '\n' || c == '\r') {
          quote = 0;
        }
        continue;
      }
      if (c == '"' || c == '\'') {
        quote = c;
      } else if (c == '{') {
        braceDepth++;
      } else if (c == '}') {
        if (braceDepth == 0) {
          if (i + 1 < len && input.charAt(i + 1) == '}') {
            return i;
          }
        } else {
          braceDepth--;
        }
      }
    }
    return -1;
  }
}
