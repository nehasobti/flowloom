package io.flowloom.expression.functions;

import static io.flowloom.expression.FunctionCategory.NUMBER;
import static io.flowloom.expression.ParamSpec.optional;
import static io.flowloom.expression.ParamSpec.required;
import static io.flowloom.expression.ParamSpec.variadic;
import static io.flowloom.expression.ValueType.ARRAY;
import static io.flowloom.expression.ValueType.NULL;
import static io.flowloom.expression.ValueType.STRING;
import static io.flowloom.expression.functions.FnSupport.MATH_CONTEXT;
import static io.flowloom.expression.functions.FnSupport.fn;
import static io.flowloom.expression.functions.FnSupport.normalize;
import static io.flowloom.expression.functions.FnSupport.normalizeNumber;
import static io.flowloom.expression.functions.FnSupport.optionalInt;
import static io.flowloom.expression.functions.FnSupport.requireArray;
import static io.flowloom.expression.functions.FnSupport.requireInt;
import static io.flowloom.expression.functions.FnSupport.requireNumber;
import static io.flowloom.expression.functions.FnSupport.wrongType;

import io.flowloom.expression.ExpressionFunction;
import io.flowloom.expression.FunctionException;
import io.flowloom.expression.FunctionSignature;
import io.flowloom.expression.ValueType;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

final class NumberFunctions {

  private static final Pattern NUMBER_TEXT =
      Pattern.compile("^[+-]?[0-9]+(\\.[0-9]+)?([eE][+-]?[0-9]+)?$");

  private NumberFunctions() {}

  static List<ExpressionFunction> all() {
    return List.of(
        round(),
        floor(),
        ceil(),
        abs(),
        min(),
        max(),
        sum(),
        avg(),
        clamp(),
        pow(),
        sqrt(),
        toNumber(),
        formatNumber());
  }

  private static ExpressionFunction round() {
    FunctionSignature sig =
        new FunctionSignature(
            "round",
            NUMBER,
            List.of(required("value", ValueType.NUMBER), optional("digits", ValueType.NUMBER)),
            Set.of(ValueType.NUMBER),
            "Rounds a number using HALF_UP to the given decimal digits (-10..10, default 0).",
            "round(2.5)",
            "3");
    return fn(
        sig,
        (args, ctx) -> {
          BigDecimal n = requireNumber(sig, args, 0);
          int digits = optionalInt(sig, args, 1, 0);
          if (digits < -10 || digits > 10) {
            throw new FunctionException("round: digits must be between -10 and 10");
          }
          return normalizeNumber(n.setScale(digits, RoundingMode.HALF_UP));
        });
  }

  private static ExpressionFunction floor() {
    FunctionSignature sig =
        new FunctionSignature(
            "floor",
            NUMBER,
            List.of(required("value", ValueType.NUMBER)),
            Set.of(ValueType.NUMBER),
            "Rounds a number down toward negative infinity.",
            "floor(2.9)",
            "2");
    return fn(
        sig,
        (args, ctx) ->
            normalizeNumber(requireNumber(sig, args, 0).setScale(0, RoundingMode.FLOOR)));
  }

  private static ExpressionFunction ceil() {
    FunctionSignature sig =
        new FunctionSignature(
            "ceil",
            NUMBER,
            List.of(required("value", ValueType.NUMBER)),
            Set.of(ValueType.NUMBER),
            "Rounds a number up toward positive infinity.",
            "ceil(2.1)",
            "3");
    return fn(
        sig,
        (args, ctx) ->
            normalizeNumber(requireNumber(sig, args, 0).setScale(0, RoundingMode.CEILING)));
  }

  private static ExpressionFunction abs() {
    FunctionSignature sig =
        new FunctionSignature(
            "abs",
            NUMBER,
            List.of(required("value", ValueType.NUMBER)),
            Set.of(ValueType.NUMBER),
            "Returns the absolute value of a number.",
            "abs(-7.5)",
            "7.5");
    return fn(sig, (args, ctx) -> normalizeNumber(requireNumber(sig, args, 0).abs()));
  }

  private static ExpressionFunction min() {
    FunctionSignature sig =
        new FunctionSignature(
            "min",
            NUMBER,
            List.of(required("first", ValueType.NUMBER, ARRAY), variadic("more", ValueType.NUMBER)),
            Set.of(ValueType.NUMBER, NULL),
            "Returns the smallest number from arguments or a single array.",
            "min(5, 2, 9)",
            "2");
    return fn(sig, (args, ctx) -> extremum(sig, args, ctx, true));
  }

  private static ExpressionFunction max() {
    FunctionSignature sig =
        new FunctionSignature(
            "max",
            NUMBER,
            List.of(required("first", ValueType.NUMBER, ARRAY), variadic("more", ValueType.NUMBER)),
            Set.of(ValueType.NUMBER, NULL),
            "Returns the largest number from arguments or a single array.",
            "max(5, 2, 9)",
            "9");
    return fn(sig, (args, ctx) -> extremum(sig, args, ctx, false));
  }

  private static BigDecimal extremum(
      FunctionSignature sig,
      List<Object> args,
      io.flowloom.expression.CallContext ctx,
      boolean pickMin) {
    List<BigDecimal> nums = new ArrayList<>();
    if (args.size() == 1 && args.getFirst() instanceof List<?> list) {
      if (list.isEmpty()) {
        return null;
      }
      for (Object item : list) {
        ctx.chargeSteps(1);
        Object norm = normalize(item);
        if (!(norm instanceof BigDecimal bd)) {
          throw new FunctionException(
              sig.name() + ": array elements must be numbers, got " + FnSupport.typeName(norm));
        }
        nums.add(bd);
      }
    } else {
      for (int i = 0; i < args.size(); i++) {
        ctx.chargeSteps(1);
        nums.add(requireNumber(sig, args, i));
      }
    }
    BigDecimal best = nums.getFirst();
    for (int i = 1; i < nums.size(); i++) {
      int cmp = nums.get(i).compareTo(best);
      if (pickMin ? cmp < 0 : cmp > 0) {
        best = nums.get(i);
      }
    }
    return best;
  }

  private static ExpressionFunction sum() {
    FunctionSignature sig =
        new FunctionSignature(
            "sum",
            NUMBER,
            List.of(required("items", ARRAY)),
            Set.of(ValueType.NUMBER),
            "Returns the sum of an array of numbers (0 for an empty array).",
            "sum([1, 2, 3])",
            "6");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          BigDecimal total = BigDecimal.ZERO;
          for (Object item : items) {
            ctx.chargeSteps(1);
            Object norm = normalize(item);
            if (!(norm instanceof BigDecimal bd)) {
              throw new FunctionException(
                  "sum: array elements must be numbers, got " + FnSupport.typeName(norm));
            }
            total = normalizeNumber(total.add(bd, MATH_CONTEXT));
          }
          return total;
        });
  }

  private static ExpressionFunction avg() {
    FunctionSignature sig =
        new FunctionSignature(
            "avg",
            NUMBER,
            List.of(required("items", ARRAY)),
            Set.of(ValueType.NUMBER, NULL),
            "Returns the arithmetic mean of an array of numbers, or null if empty.",
            "avg([2, 4, 6])",
            "4");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          if (items.isEmpty()) {
            return null;
          }
          BigDecimal total = BigDecimal.ZERO;
          for (Object item : items) {
            ctx.chargeSteps(1);
            Object norm = normalize(item);
            if (!(norm instanceof BigDecimal bd)) {
              throw new FunctionException(
                  "avg: array elements must be numbers, got " + FnSupport.typeName(norm));
            }
            total = normalizeNumber(total.add(bd, MATH_CONTEXT));
          }
          return normalizeNumber(total.divide(BigDecimal.valueOf(items.size()), MATH_CONTEXT));
        });
  }

  private static ExpressionFunction clamp() {
    FunctionSignature sig =
        new FunctionSignature(
            "clamp",
            NUMBER,
            List.of(
                required("value", ValueType.NUMBER),
                required("lo", ValueType.NUMBER),
                required("hi", ValueType.NUMBER)),
            Set.of(ValueType.NUMBER),
            "Clamps value to the inclusive range [lo, hi].",
            "clamp(15, 0, 10)",
            "10");
    return fn(
        sig,
        (args, ctx) -> {
          BigDecimal n = requireNumber(sig, args, 0);
          BigDecimal lo = requireNumber(sig, args, 1);
          BigDecimal hi = requireNumber(sig, args, 2);
          if (lo.compareTo(hi) > 0) {
            throw new FunctionException("clamp: lo must be <= hi");
          }
          if (n.compareTo(lo) < 0) {
            return lo;
          }
          if (n.compareTo(hi) > 0) {
            return hi;
          }
          return n;
        });
  }

  private static ExpressionFunction pow() {
    FunctionSignature sig =
        new FunctionSignature(
            "pow",
            NUMBER,
            List.of(required("base", ValueType.NUMBER), required("exp", ValueType.NUMBER)),
            Set.of(ValueType.NUMBER),
            "Raises base to an integer exponent between -1000 and 1000.",
            "pow(2, 10)",
            "1024");
    return fn(
        sig,
        (args, ctx) -> {
          BigDecimal base = requireNumber(sig, args, 0);
          int exp = requireInt(sig, args, 1);
          if (exp < -1000 || exp > 1000) {
            throw new FunctionException("pow: exponent must be between -1000 and 1000");
          }
          if (exp == 0) {
            return BigDecimal.ONE;
          }
          if (exp < 0 && base.compareTo(BigDecimal.ZERO) == 0) {
            throw new FunctionException("pow: cannot raise 0 to a negative power");
          }
          int absExp = Math.abs(exp);
          BigDecimal result = BigDecimal.ONE;
          BigDecimal factor = base;
          int remaining = absExp;
          while (remaining > 0) {
            ctx.chargeSteps(1);
            if ((remaining & 1) == 1) {
              result = normalizeNumber(result.multiply(factor, MATH_CONTEXT));
            }
            remaining >>>= 1;
            if (remaining > 0) {
              factor = normalizeNumber(factor.multiply(factor, MATH_CONTEXT));
            }
          }
          if (exp < 0) {
            if (result.compareTo(BigDecimal.ZERO) == 0) {
              throw new FunctionException("Number exceeds maximum magnitude of 1e308");
            }
            result = normalizeNumber(BigDecimal.ONE.divide(result, MATH_CONTEXT));
          }
          return result;
        });
  }

  private static ExpressionFunction sqrt() {
    FunctionSignature sig =
        new FunctionSignature(
            "sqrt",
            NUMBER,
            List.of(required("value", ValueType.NUMBER)),
            Set.of(ValueType.NUMBER),
            "Returns the square root of a non-negative number.",
            "sqrt(81)",
            "9");
    return fn(
        sig,
        (args, ctx) -> {
          BigDecimal n = requireNumber(sig, args, 0);
          if (n.compareTo(BigDecimal.ZERO) < 0) {
            throw new FunctionException("sqrt: cannot take square root of a negative number");
          }
          return normalizeNumber(n.sqrt(MATH_CONTEXT));
        });
  }

  private static ExpressionFunction toNumber() {
    FunctionSignature sig =
        new FunctionSignature(
            "toNumber",
            NUMBER,
            List.of(required("value", ValueType.NUMBER, STRING)),
            Set.of(ValueType.NUMBER),
            "Converts a number or numeric string to a number.",
            "toNumber('42.5')",
            "42.5");
    return fn(
        sig,
        (args, ctx) -> {
          Object v = normalize(args.get(0));
          if (v instanceof BigDecimal bd) {
            return bd;
          }
          if (v instanceof String s) {
            String trimmed = s.strip();
            if (!NUMBER_TEXT.matcher(trimmed).matches()) {
              throw new FunctionException("toNumber: invalid number '" + trimmed + "'");
            }
            // Validate bounds via JsonCodecSupport's bounded number check
            String unsigned = trimmed.startsWith("+") ? trimmed.substring(1) : trimmed;
            Object parsed = JsonCodecSupport.parse(unsigned, ctx);
            return normalizeNumber((BigDecimal) parsed);
          }
          throw wrongType(sig, 0, "a number or string", v);
        });
  }

  private static ExpressionFunction formatNumber() {
    FunctionSignature sig =
        new FunctionSignature(
            "formatNumber",
            NUMBER,
            List.of(required("value", ValueType.NUMBER), optional("decimals", ValueType.NUMBER)),
            Set.of(STRING),
            "Formats a number with thousands grouping and fixed decimal places (HALF_UP).",
            "formatNumber(1234.5, 2)",
            "\"1,234.50\"");
    return fn(
        sig,
        (args, ctx) -> {
          BigDecimal n = requireNumber(sig, args, 0);
          int decimals = optionalInt(sig, args, 1, 0);
          if (decimals < 0 || decimals > 20) {
            throw new FunctionException("formatNumber: decimals must be between 0 and 20");
          }
          BigDecimal rounded = n.setScale(decimals, RoundingMode.HALF_UP);
          StringBuilder pattern = new StringBuilder("#,##0");
          if (decimals > 0) {
            pattern.append('.');
            for (int i = 0; i < decimals; i++) {
              pattern.append('0');
            }
          }
          DecimalFormat df =
              new DecimalFormat(pattern.toString(), DecimalFormatSymbols.getInstance(Locale.ROOT));
          df.setRoundingMode(RoundingMode.HALF_UP);
          return df.format(rounded);
        });
  }
}
