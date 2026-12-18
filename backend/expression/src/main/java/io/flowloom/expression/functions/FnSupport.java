package io.flowloom.expression.functions;

import io.flowloom.expression.CallContext;
import io.flowloom.expression.ExpressionFunction;
import io.flowloom.expression.FunctionException;
import io.flowloom.expression.FunctionSignature;
import io.flowloom.expression.LambdaValue;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.math.MathContext;
import java.util.List;
import java.util.Map;
import java.util.function.BiFunction;

final class FnSupport {

  static final MathContext MATH_CONTEXT = MathContext.DECIMAL128;
  static final BigDecimal MAX_NUMBER = new BigDecimal("1e308");
  static final BigDecimal MIN_POSITIVE = new BigDecimal("1e-308");
  private static final BigDecimal INT_MIN = BigDecimal.valueOf(Integer.MIN_VALUE);
  private static final BigDecimal INT_MAX = BigDecimal.valueOf(Integer.MAX_VALUE);

  private FnSupport() {}

  static ExpressionFunction fn(
      FunctionSignature sig, BiFunction<List<Object>, CallContext, Object> impl) {
    return new ExpressionFunction() {
      @Override
      public FunctionSignature signature() {
        return sig;
      }

      @Override
      public Object call(List<Object> args, CallContext ctx) {
        ctx.chargeSteps(1);
        return impl.apply(args, ctx);
      }
    };
  }

  static void chargeChars(CallContext ctx, int chars) {
    int extra = chars / 100;
    if (extra > 0) {
      ctx.chargeSteps(extra);
    }
  }

  static void chargeSort(CallContext ctx, int n) {
    if (n <= 1) {
      return;
    }
    long cost = Math.max(n, (long) Math.ceil(n * (Math.log(n) / Math.log(2.0))));
    ctx.chargeSteps((int) Math.min(Integer.MAX_VALUE, cost));
  }

  static String requireString(FunctionSignature sig, List<Object> args, int idx) {
    Object v = args.get(idx);
    if (v instanceof String s) {
      return s;
    }
    throw wrongType(sig, idx, "a string", v);
  }

  static String optionalString(
      FunctionSignature sig, List<Object> args, int idx, String defaultVal) {
    if (idx >= args.size()) {
      return defaultVal;
    }
    return requireString(sig, args, idx);
  }

  static BigDecimal requireNumber(FunctionSignature sig, List<Object> args, int idx) {
    Object v = normalize(args.get(idx));
    if (v instanceof BigDecimal bd) {
      return bd;
    }
    throw wrongType(sig, idx, "a number", v);
  }

  static int requireInt(FunctionSignature sig, List<Object> args, int idx) {
    BigDecimal bd = requireNumber(sig, args, idx);
    BigDecimal stripped = bd.stripTrailingZeros();
    if (stripped.scale() > 0
        || stripped.compareTo(INT_MIN) < 0
        || stripped.compareTo(INT_MAX) > 0) {
      throw new FunctionException(
          sig.name()
              + ": argument "
              + (idx + 1)
              + " ("
              + paramName(sig, idx)
              + ") must be an integer, got "
              + bd.toPlainString());
    }
    return stripped.intValueExact();
  }

  static int optionalInt(FunctionSignature sig, List<Object> args, int idx, int defaultVal) {
    if (idx >= args.size()) {
      return defaultVal;
    }
    return requireInt(sig, args, idx);
  }

  static boolean optionalBoolean(
      FunctionSignature sig, List<Object> args, int idx, boolean defaultVal) {
    if (idx >= args.size()) {
      return defaultVal;
    }
    Object v = args.get(idx);
    if (v instanceof Boolean b) {
      return b;
    }
    throw wrongType(sig, idx, "a boolean", v);
  }

  static List<?> requireArray(FunctionSignature sig, List<Object> args, int idx) {
    Object v = args.get(idx);
    if (v instanceof List<?> list) {
      return list;
    }
    throw wrongType(sig, idx, "an array", v);
  }

  static Map<?, ?> requireObject(FunctionSignature sig, List<Object> args, int idx) {
    Object v = args.get(idx);
    if (v instanceof Map<?, ?> map) {
      return map;
    }
    throw wrongType(sig, idx, "an object", v);
  }

  static LambdaValue requireLambda(FunctionSignature sig, List<Object> args, int idx) {
    Object v = args.get(idx);
    if (v instanceof LambdaValue lv) {
      return lv;
    }
    throw wrongType(sig, idx, "a lambda", v);
  }

  static FunctionException wrongType(
      FunctionSignature sig, int idx, String expected, Object actual) {
    return new FunctionException(
        sig.name()
            + ": argument "
            + (idx + 1)
            + " ("
            + paramName(sig, idx)
            + ") must be "
            + expected
            + ", got "
            + typeName(actual));
  }

  private static String paramName(FunctionSignature sig, int idx) {
    if (idx < sig.params().size()) {
      return sig.params().get(idx).name();
    }
    return sig.params().getLast().name();
  }

  static String typeName(Object value) {
    if (value == null) {
      return "null";
    }
    if (value instanceof Boolean) {
      return "boolean";
    }
    if (value instanceof Number) {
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

  static Object normalize(Object raw) {
    if (raw == null
        || raw instanceof Boolean
        || raw instanceof String
        || raw instanceof List<?>
        || raw instanceof Map<?, ?>) {
      return raw;
    }
    if (raw instanceof BigDecimal bd) {
      return normalizeNumber(bd);
    }
    if (raw instanceof Integer
        || raw instanceof Long
        || raw instanceof Short
        || raw instanceof Byte) {
      return BigDecimal.valueOf(((Number) raw).longValue());
    }
    if (raw instanceof BigInteger bi) {
      return normalizeNumber(new BigDecimal(bi));
    }
    if (raw instanceof Double d) {
      if (Double.isNaN(d) || Double.isInfinite(d)) {
        throw new FunctionException("Invalid number value: " + d);
      }
      return normalizeNumber(BigDecimal.valueOf(d));
    }
    if (raw instanceof Float f) {
      if (Float.isNaN(f) || Float.isInfinite(f)) {
        throw new FunctionException("Invalid number value: " + f);
      }
      return normalizeNumber(BigDecimal.valueOf(f));
    }
    throw new FunctionException("Unsupported value type: " + raw.getClass().getSimpleName());
  }

  static BigDecimal normalizeNumber(BigDecimal value) {
    BigDecimal abs = value.abs();
    if (abs.compareTo(MAX_NUMBER) > 0) {
      throw new FunctionException("Number exceeds maximum magnitude of 1e308");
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

  static String toText(Object raw, CallContext ctx) {
    Object v = normalize(raw);
    if (v == null) {
      return "";
    }
    if (v instanceof String s) {
      return s;
    }
    if (v instanceof BigDecimal bd) {
      return bd.toPlainString();
    }
    if (v instanceof Boolean b) {
      return Boolean.toString(b);
    }
    return JsonCodecSupport.write(v, false, ctx);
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

  static boolean deepEquals(Object rawA, Object rawB, CallContext ctx) {
    return deepEquals(rawA, rawB, ctx, 0);
  }

  private static boolean deepEquals(Object rawA, Object rawB, CallContext ctx, int depth) {
    if (depth > 128) {
      throw new FunctionException("Value nesting is too deep to compare");
    }
    Object a = normalize(rawA);
    Object b = normalize(rawB);
    if (a == b) {
      return true;
    }
    if (a == null || b == null) {
      return false;
    }
    if (a instanceof BigDecimal na && b instanceof BigDecimal nb) {
      return na.compareTo(nb) == 0;
    }
    if (a instanceof Boolean ba && b instanceof Boolean bb) {
      return ba.equals(bb);
    }
    if (a instanceof String sa && b instanceof String sb) {
      return sa.equals(sb);
    }
    if (a instanceof List<?> la && b instanceof List<?> lb) {
      if (la.size() != lb.size()) {
        return false;
      }
      for (int i = 0; i < la.size(); i++) {
        ctx.chargeSteps(1);
        if (!deepEquals(la.get(i), lb.get(i), ctx, depth + 1)) {
          return false;
        }
      }
      return true;
    }
    if (a instanceof Map<?, ?> ma && b instanceof Map<?, ?> mb) {
      if (ma.size() != mb.size()) {
        return false;
      }
      for (Map.Entry<?, ?> entry : ma.entrySet()) {
        ctx.chargeSteps(1);
        if (!mb.containsKey(entry.getKey())) {
          return false;
        }
        if (!deepEquals(entry.getValue(), mb.get(entry.getKey()), ctx, depth + 1)) {
          return false;
        }
      }
      return true;
    }
    return false;
  }
}
