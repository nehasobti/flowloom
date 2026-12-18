package io.flowloom.expression.internal;

import io.flowloom.expression.EvaluationErrorCode;
import io.flowloom.expression.Span;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/** Pure-Java compact JSON serializer with step and string-length limit enforcement. */
final class CompactJsonWriter {

  private static final int MAX_SERIALIZATION_DEPTH = 128;

  private CompactJsonWriter() {}

  static String write(Object value, TreeEvaluator evaluator, Span span) {
    StringBuilder sb = new StringBuilder();
    appendValue(sb, value, evaluator, span, 0);
    return sb.toString();
  }

  private static void appendValue(
      StringBuilder sb, Object raw, TreeEvaluator evaluator, Span span, int depth) {
    if (depth > MAX_SERIALIZATION_DEPTH) {
      throw new EvalAbortException(
          EvaluationErrorCode.VALUE_TOO_LARGE, "Value nesting is too deep to serialize", span);
    }
    evaluator.chargeStepsAt(1, span);
    Object value = ValueOps.normalizeLazy(raw, span);
    if (value == null) {
      appendChecked(sb, "null", evaluator, span);
      return;
    }
    if (value instanceof Boolean b) {
      appendChecked(sb, Boolean.toString(b), evaluator, span);
      return;
    }
    if (value instanceof BigDecimal bd) {
      appendChecked(sb, bd.toPlainString(), evaluator, span);
      return;
    }
    if (value instanceof String s) {
      appendJsonString(sb, s, evaluator, span);
      return;
    }
    if (value instanceof List<?> list) {
      appendChecked(sb, "[", evaluator, span);
      for (int i = 0; i < list.size(); i++) {
        if (i > 0) {
          appendChecked(sb, ",", evaluator, span);
        }
        appendValue(sb, list.get(i), evaluator, span, depth + 1);
      }
      appendChecked(sb, "]", evaluator, span);
      return;
    }
    if (value instanceof Map<?, ?> map) {
      appendChecked(sb, "{", evaluator, span);
      boolean first = true;
      for (Map.Entry<?, ?> entry : map.entrySet()) {
        if (!(entry.getKey() instanceof String key)) {
          throw new EvalAbortException(
              EvaluationErrorCode.INVALID_INPUT,
              "Object keys must be strings, got "
                  + (entry.getKey() == null ? "null" : entry.getKey().getClass().getSimpleName()),
              span);
        }
        if (!first) {
          appendChecked(sb, ",", evaluator, span);
        }
        first = false;
        appendJsonString(sb, key, evaluator, span);
        appendChecked(sb, ":", evaluator, span);
        appendValue(sb, entry.getValue(), evaluator, span, depth + 1);
      }
      appendChecked(sb, "}", evaluator, span);
      return;
    }
    throw new EvalAbortException(
        EvaluationErrorCode.INVALID_INPUT,
        "Unsupported value type: " + value.getClass().getSimpleName(),
        span);
  }

  private static void appendJsonString(
      StringBuilder sb, String s, TreeEvaluator evaluator, Span span) {
    appendChecked(sb, "\"", evaluator, span);
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      String piece =
          switch (c) {
            case '"' -> "\\\"";
            case '\\' -> "\\\\";
            case '\b' -> "\\b";
            case '\f' -> "\\f";
            case '\n' -> "\\n";
            case '\r' -> "\\r";
            case '\t' -> "\\t";
            default -> c < 0x20 ? String.format("\\u%04x", (int) c) : null;
          };
      if (piece != null) {
        appendChecked(sb, piece, evaluator, span);
      } else {
        evaluator.checkStringLengthAt(sb.length() + 1, span);
        sb.append(c);
      }
    }
    appendChecked(sb, "\"", evaluator, span);
  }

  private static void appendChecked(
      StringBuilder sb, String text, TreeEvaluator evaluator, Span span) {
    evaluator.checkStringLengthAt(sb.length() + text.length(), span);
    sb.append(text);
  }
}
