package io.flowloom.expression.internal;

import io.flowloom.expression.EvaluationErrorCode;
import io.flowloom.expression.Span;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.math.MathContext;
import java.util.List;
import java.util.Map;

final class ValueOps {

  static final MathContext MATH_CONTEXT = MathContext.DECIMAL128;
  static final BigDecimal MAX_NUMBER = new BigDecimal("1e308");
  static final BigDecimal MIN_POSITIVE = new BigDecimal("1e-308");
  static final int MAX_PREVIEW_CHARS = 100;
  private static final BigDecimal INT_MIN = BigDecimal.valueOf(Integer.MIN_VALUE);
  private static final BigDecimal INT_MAX = BigDecimal.valueOf(Integer.MAX_VALUE);

  private ValueOps() {}

  static String truncate(String text) {
    if (text == null || text.length() <= MAX_PREVIEW_CHARS) {
      return text == null ? "" : text;
    }
    return text.substring(0, MAX_PREVIEW_CHARS) + "\u2026";
  }

  static BigDecimal normalizeNumber(BigDecimal value, Span span) {
    BigDecimal abs = value.abs();
    if (abs.compareTo(MAX_NUMBER) > 0) {
      throw new EvalAbortException(
          EvaluationErrorCode.NUMBER_OVERFLOW, "Number exceeds maximum magnitude of 1e308", span);
    }
    if (abs.compareTo(BigDecimal.ZERO) == 0 || abs.compareTo(MIN_POSITIVE) < 0) {
      return BigDecimal.ZERO;
    }
    BigDecimal stripped = value.stripTrailingZeros();
    if (stripped.scale() < 0) {
      stripped = stripped.setScale(0);
    }
    return stripped;
  }

  /**
   * Lazily normalizes a single scalar or validates a container reference without deep-copying
   * nested lists or maps.
   */
  static Object normalizeLazy(Object raw, Span span) {
    if (raw == null || raw instanceof Boolean || raw instanceof String) {
      return raw;
    }
    if (raw instanceof BigDecimal bd) {
      return normalizeNumber(bd, span);
    }
    if (raw instanceof Integer
        || raw instanceof Long
        || raw instanceof Short
        || raw instanceof Byte) {
      return BigDecimal.valueOf(((Number) raw).longValue());
    }
    if (raw instanceof BigInteger bi) {
      return normalizeNumber(new BigDecimal(bi), span);
    }
    if (raw instanceof Double d) {
      if (Double.isNaN(d) || Double.isInfinite(d)) {
        throw new EvalAbortException(
            EvaluationErrorCode.INVALID_INPUT,
            "Invalid number value (" + d + ") in input data",
            span);
      }
      return normalizeNumber(BigDecimal.valueOf(d), span);
    }
    if (raw instanceof Float f) {
      if (Float.isNaN(f) || Float.isInfinite(f)) {
        throw new EvalAbortException(
            EvaluationErrorCode.INVALID_INPUT,
            "Invalid number value (" + f + ") in input data",
            span);
      }
      return normalizeNumber(BigDecimal.valueOf(f), span);
    }
    if (raw instanceof List<?> || raw instanceof Map<?, ?>) {
      return raw;
    }
    throw new EvalAbortException(
        EvaluationErrorCode.INVALID_INPUT,
        "Unsupported input value type: " + raw.getClass().getSimpleName(),
        span);
  }

  static boolean isTruthy(Object value) {
    if (value == null) {
      return false;
    }
    if (value instanceof Boolean b) {
      return b;
    }
    if (value instanceof BigDecimal bd) {
      return bd.compareTo(BigDecimal.ZERO) != 0;
    }
    if (value instanceof String s) {
      return !s.isEmpty();
    }
    return true;
  }

  static String typeName(Object value) {
    if (value == null) {
      return "null";
    }
    if (value instanceof Boolean) {
      return "boolean";
    }
    if (value instanceof BigDecimal) {
      return "number";
    }
    if (value instanceof String) {
      return "string";
    }
    if (value instanceof List<?>) {
      return "array";
    }
    if (value instanceof Map<?, ?>) {
      return "object";
    }
    return value.getClass().getSimpleName();
  }

  static int compareByCodePoints(String a, String b) {
    int lenA = a.length();
    int lenB = b.length();
    int ia = 0;
    int ib = 0;
    while (ia < lenA && ib < lenB) {
      int cpA = a.codePointAt(ia);
      int cpB = b.codePointAt(ib);
      if (cpA != cpB) {
        return Integer.compare(cpA, cpB);
      }
      ia += Character.charCount(cpA);
      ib += Character.charCount(cpB);
    }
    return Integer.compare(lenA - ia, lenB - ib);
  }

  static int requireIntIndex(Object value, String exprText, Span span) {
    if (!(value instanceof BigDecimal bd)) {
      throw new EvalAbortException(
          EvaluationErrorCode.TYPE_ERROR,
          "Index " + exprText + " must be an integer, got " + typeName(value),
          span);
    }
    BigDecimal stripped = bd.stripTrailingZeros();
    if (stripped.scale() > 0
        || stripped.compareTo(INT_MIN) < 0
        || stripped.compareTo(INT_MAX) > 0) {
      throw new EvalAbortException(
          EvaluationErrorCode.TYPE_ERROR,
          "Index " + exprText + " must be an integer, got " + truncate(bd.toPlainString()),
          span);
    }
    return stripped.intValueExact();
  }

  static String toConcatString(Object value, String exprText, Span span) {
    if (value == null) {
      return "";
    }
    if (value instanceof String s) {
      return s;
    }
    if (value instanceof BigDecimal bd) {
      return bd.toPlainString();
    }
    if (value instanceof Boolean b) {
      return Boolean.toString(b);
    }
    throw new EvalAbortException(
        EvaluationErrorCode.TYPE_ERROR,
        "Cannot concatenate string with " + typeName(value) + " (" + exprText + ")",
        span);
  }
}
