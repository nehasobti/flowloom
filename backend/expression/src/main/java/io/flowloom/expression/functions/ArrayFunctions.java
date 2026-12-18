package io.flowloom.expression.functions;

import static io.flowloom.expression.FunctionCategory.ARRAY;
import static io.flowloom.expression.ParamSpec.lambda;
import static io.flowloom.expression.ParamSpec.optional;
import static io.flowloom.expression.ParamSpec.required;
import static io.flowloom.expression.ParamSpec.variadic;
import static io.flowloom.expression.ValueType.ANY;
import static io.flowloom.expression.ValueType.BOOLEAN;
import static io.flowloom.expression.ValueType.NULL;
import static io.flowloom.expression.ValueType.NUMBER;
import static io.flowloom.expression.ValueType.OBJECT;
import static io.flowloom.expression.ValueType.STRING;
import static io.flowloom.expression.functions.FnSupport.chargeSort;
import static io.flowloom.expression.functions.FnSupport.compareByCodePoints;
import static io.flowloom.expression.functions.FnSupport.deepEquals;
import static io.flowloom.expression.functions.FnSupport.fn;
import static io.flowloom.expression.functions.FnSupport.isTruthy;
import static io.flowloom.expression.functions.FnSupport.normalize;
import static io.flowloom.expression.functions.FnSupport.optionalInt;
import static io.flowloom.expression.functions.FnSupport.optionalString;
import static io.flowloom.expression.functions.FnSupport.requireArray;
import static io.flowloom.expression.functions.FnSupport.requireInt;
import static io.flowloom.expression.functions.FnSupport.requireLambda;
import static io.flowloom.expression.functions.FnSupport.requireString;
import static io.flowloom.expression.functions.FnSupport.toText;

import io.flowloom.expression.ExpressionFunction;
import io.flowloom.expression.FunctionException;
import io.flowloom.expression.FunctionSignature;
import io.flowloom.expression.LambdaValue;
import io.flowloom.expression.ValueType;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

final class ArrayFunctions {

  private ArrayFunctions() {}

  static List<ExpressionFunction> all() {
    return List.of(
        map(), filter(), find(), some(), every(), reduce(), sortBy(), sort(), unique(), first(),
        last(), pluck(), flatten(), range(), chunk(), groupBy(), reverse(), concat(), indexOf());
  }

  private static ExpressionFunction map() {
    FunctionSignature sig =
        new FunctionSignature(
            "map",
            ARRAY,
            List.of(required("items", ValueType.ARRAY), lambda("fn", 2)),
            Set.of(ValueType.ARRAY),
            "Transforms each element of items using fn(item, index).",
            "map([1, 2, 3], x => x * 2)",
            "[2,4,6]");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          LambdaValue fn = requireLambda(sig, args, 1);
          ctx.checkArrayLength(items.size());
          List<Object> out = new ArrayList<>(items.size());
          for (int i = 0; i < items.size(); i++) {
            ctx.chargeSteps(1);
            out.add(normalize(fn.apply(items.get(i), BigDecimal.valueOf(i))));
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction filter() {
    FunctionSignature sig =
        new FunctionSignature(
            "filter",
            ARRAY,
            List.of(required("items", ValueType.ARRAY), lambda("predicate", 2)),
            Set.of(ValueType.ARRAY),
            "Keeps elements for which predicate(item, index) is truthy.",
            "filter([1, 2, 3, 4], x => x > 2)",
            "[3,4]");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          LambdaValue pred = requireLambda(sig, args, 1);
          List<Object> out = new ArrayList<>();
          for (int i = 0; i < items.size(); i++) {
            ctx.chargeSteps(1);
            Object item = normalize(items.get(i));
            if (isTruthy(pred.apply(item, BigDecimal.valueOf(i)))) {
              ctx.checkArrayLength(out.size() + 1);
              out.add(item);
            }
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction find() {
    FunctionSignature sig =
        new FunctionSignature(
            "find",
            ARRAY,
            List.of(required("items", ValueType.ARRAY), lambda("predicate", 2)),
            Set.of(ANY, NULL),
            "Returns the first element matching predicate(item, index), or null if none.",
            "find([1, 2, 3], x => x > 1)",
            "2");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          LambdaValue pred = requireLambda(sig, args, 1);
          for (int i = 0; i < items.size(); i++) {
            ctx.chargeSteps(1);
            Object item = normalize(items.get(i));
            if (isTruthy(pred.apply(item, BigDecimal.valueOf(i)))) {
              return item;
            }
          }
          return null;
        });
  }

  private static ExpressionFunction some() {
    FunctionSignature sig =
        new FunctionSignature(
            "some",
            ARRAY,
            List.of(required("items", ValueType.ARRAY), lambda("predicate", 2)),
            Set.of(BOOLEAN),
            "Returns true if predicate(item, index) is truthy for at least one element.",
            "some([1, 2, 3], x => x == 2)",
            "true");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          LambdaValue pred = requireLambda(sig, args, 1);
          for (int i = 0; i < items.size(); i++) {
            ctx.chargeSteps(1);
            if (isTruthy(pred.apply(normalize(items.get(i)), BigDecimal.valueOf(i)))) {
              return Boolean.TRUE;
            }
          }
          return Boolean.FALSE;
        });
  }

  private static ExpressionFunction every() {
    FunctionSignature sig =
        new FunctionSignature(
            "every",
            ARRAY,
            List.of(required("items", ValueType.ARRAY), lambda("predicate", 2)),
            Set.of(BOOLEAN),
            "Returns true if predicate(item, index) is truthy for every element.",
            "every([2, 4, 6], x => x % 2 == 0)",
            "true");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          LambdaValue pred = requireLambda(sig, args, 1);
          for (int i = 0; i < items.size(); i++) {
            ctx.chargeSteps(1);
            if (!isTruthy(pred.apply(normalize(items.get(i)), BigDecimal.valueOf(i)))) {
              return Boolean.FALSE;
            }
          }
          return Boolean.TRUE;
        });
  }

  private static ExpressionFunction reduce() {
    FunctionSignature sig =
        new FunctionSignature(
            "reduce",
            ARRAY,
            List.of(required("items", ValueType.ARRAY), lambda("fn", 2), required("initial", ANY)),
            Set.of(ANY),
            "Folds items left-to-right with fn(acc, item) starting from initial.",
            "reduce([1, 2, 3], (acc, x) => acc + x, 0)",
            "6");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          LambdaValue fn = requireLambda(sig, args, 1);
          Object acc = normalize(args.get(2));
          for (int i = 0; i < items.size(); i++) {
            ctx.chargeSteps(1);
            acc = normalize(fn.apply(acc, normalize(items.get(i)), BigDecimal.valueOf(i)));
          }
          return acc;
        });
  }

  private static ExpressionFunction sortBy() {
    FunctionSignature sig =
        new FunctionSignature(
            "sortBy",
            ARRAY,
            List.of(
                required("items", ValueType.ARRAY),
                lambda("keyFn", 2),
                optional("direction", STRING)),
            Set.of(ValueType.ARRAY),
            "Stably sorts items by a numeric or string key in 'asc' (default) or 'desc' order.",
            "sortBy([{n: 2}, {n: 1}], x => x.n)",
            "[{\"n\":1},{\"n\":2}]");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          LambdaValue keyFn = requireLambda(sig, args, 1);
          boolean desc = parseDirection(sig, optionalString(sig, args, 2, "asc"));
          ctx.checkArrayLength(items.size());
          chargeSort(ctx, items.size());
          if (items.isEmpty()) {
            return List.of();
          }
          record Keyed(Object item, Object key) {}
          List<Keyed> keyed = new ArrayList<>(items.size());
          Boolean numericKeys = null;
          for (int i = 0; i < items.size(); i++) {
            Object item = normalize(items.get(i));
            Object key = normalize(keyFn.apply(item, BigDecimal.valueOf(i)));
            numericKeys = validateSortKey(sig.name(), key, numericKeys);
            keyed.add(new Keyed(item, key));
          }
          boolean isNum = Boolean.TRUE.equals(numericKeys);
          keyed.sort((a, b) -> {
            int cmp =
                isNum
                    ? ((BigDecimal) a.key()).compareTo((BigDecimal) b.key())
                    : compareByCodePoints((String) a.key(), (String) b.key());
            return desc ? -cmp : cmp;
          });
          List<Object> out = new ArrayList<>(keyed.size());
          for (Keyed k : keyed) {
            out.add(k.item());
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction sort() {
    FunctionSignature sig =
        new FunctionSignature(
            "sort",
            ARRAY,
            List.of(required("items", ValueType.ARRAY), optional("direction", STRING)),
            Set.of(ValueType.ARRAY),
            "Sorts an array of all numbers or all strings in 'asc' (default) or 'desc' order.",
            "sort([3, 1, 2])",
            "[1,2,3]");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          boolean desc = parseDirection(sig, optionalString(sig, args, 1, "asc"));
          ctx.checkArrayLength(items.size());
          chargeSort(ctx, items.size());
          if (items.isEmpty()) {
            return List.of();
          }
          List<Object> out = new ArrayList<>(items.size());
          Boolean numericKeys = null;
          for (Object raw : items) {
            Object v = normalize(raw);
            numericKeys = validateSortKey(sig.name(), v, numericKeys);
            out.add(v);
          }
          boolean isNum = Boolean.TRUE.equals(numericKeys);
          out.sort((a, b) -> {
            int cmp =
                isNum
                    ? ((BigDecimal) a).compareTo((BigDecimal) b)
                    : compareByCodePoints((String) a, (String) b);
            return desc ? -cmp : cmp;
          });
          return Collections.unmodifiableList(out);
        });
  }

  private static boolean parseDirection(FunctionSignature sig, String dir) {
    if ("asc".equals(dir)) {
      return false;
    }
    if ("desc".equals(dir)) {
      return true;
    }
    throw new FunctionException(
        sig.name() + ": direction must be 'asc' or 'desc', got '" + dir + "'");
  }

  private static Boolean validateSortKey(String fnName, Object key, Boolean existingNumeric) {
    boolean isNum;
    if (key instanceof BigDecimal) {
      isNum = true;
    } else if (key instanceof String) {
      isNum = false;
    } else {
      throw new FunctionException(
          fnName + ": sort keys must be numbers or strings, got " + FnSupport.typeName(key));
    }
    if (existingNumeric != null && existingNumeric != isNum) {
      throw new FunctionException(fnName + ": sort keys must all be numbers or all be strings");
    }
    return isNum;
  }

  private static ExpressionFunction unique() {
    FunctionSignature sig =
        new FunctionSignature(
            "unique",
            ARRAY,
            List.of(required("items", ValueType.ARRAY)),
            Set.of(ValueType.ARRAY),
            "Removes duplicate elements using deep structural equality, keeping the first occurrence.",
            "unique([1, 2, 1, 3, 2])",
            "[1,2,3]");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          ctx.checkArrayLength(items.size());
          List<Object> out = new ArrayList<>();
          for (Object raw : items) {
            ctx.chargeSteps(1);
            Object item = normalize(raw);
            boolean seen = false;
            for (Object prev : out) {
              ctx.chargeSteps(1);
              if (deepEquals(prev, item, ctx)) {
                seen = true;
                break;
              }
            }
            if (!seen) {
              out.add(item);
            }
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction first() {
    FunctionSignature sig =
        new FunctionSignature(
            "first",
            ARRAY,
            List.of(required("items", ValueType.ARRAY)),
            Set.of(ANY, NULL),
            "Returns the first element of items, or null if empty.",
            "first([10, 20])",
            "10");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          return items.isEmpty() ? null : normalize(items.getFirst());
        });
  }

  private static ExpressionFunction last() {
    FunctionSignature sig =
        new FunctionSignature(
            "last",
            ARRAY,
            List.of(required("items", ValueType.ARRAY)),
            Set.of(ANY, NULL),
            "Returns the last element of items, or null if empty.",
            "last([10, 20])",
            "20");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          return items.isEmpty() ? null : normalize(items.getLast());
        });
  }

  private static ExpressionFunction pluck() {
    FunctionSignature sig =
        new FunctionSignature(
            "pluck",
            ARRAY,
            List.of(required("items", ValueType.ARRAY), required("field", STRING)),
            Set.of(ValueType.ARRAY),
            "Extracts field from each object in items (null when missing).",
            "pluck([{name: 'A'}, {name: 'B'}], 'name')",
            "[\"A\",\"B\"]");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          String field = requireString(sig, args, 1);
          ctx.checkArrayLength(items.size());
          List<Object> out = new ArrayList<>(items.size());
          for (Object raw : items) {
            ctx.chargeSteps(1);
            if (raw instanceof Map<?, ?> map) {
              out.add(normalize(map.get(field)));
            } else {
              out.add(null);
            }
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction flatten() {
    FunctionSignature sig =
        new FunctionSignature(
            "flatten",
            ARRAY,
            List.of(required("items", ValueType.ARRAY)),
            Set.of(ValueType.ARRAY),
            "Flattens nested arrays by one level.",
            "flatten([[1, 2], [3], 4])",
            "[1,2,3,4]");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          long total = 0;
          for (Object item : items) {
            total += item instanceof List<?> sub ? sub.size() : 1L;
            if (total > Integer.MAX_VALUE) {
              ctx.checkArrayLength(Integer.MAX_VALUE);
            }
            ctx.checkArrayLength((int) total);
          }
          List<Object> out = new ArrayList<>((int) total);
          for (Object item : items) {
            ctx.chargeSteps(1);
            if (item instanceof List<?> sub) {
              for (Object inner : sub) {
                ctx.chargeSteps(1);
                out.add(normalize(inner));
              }
            } else {
              out.add(normalize(item));
            }
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction range() {
    FunctionSignature sig =
        new FunctionSignature(
            "range",
            ARRAY,
            List.of(required("start", NUMBER), required("end", NUMBER), optional("step", NUMBER)),
            Set.of(ValueType.ARRAY),
            "Generates integers from start (inclusive) to end (exclusive) with step (default 1).",
            "range(1, 5)",
            "[1,2,3,4]");
    return fn(
        sig,
        (args, ctx) -> {
          int start = requireInt(sig, args, 0);
          int end = requireInt(sig, args, 1);
          int step = optionalInt(sig, args, 2, 1);
          if (step == 0) {
            throw new FunctionException("range: step must not be 0");
          }
          long count;
          if ((step > 0 && start >= end) || (step < 0 && start <= end)) {
            count = 0;
          } else {
            long span = Math.abs((long) end - (long) start);
            long absStep = Math.abs((long) step);
            count = (span + absStep - 1) / absStep;
          }
          if (count > Integer.MAX_VALUE) {
            ctx.checkArrayLength(Integer.MAX_VALUE);
          }
          ctx.checkArrayLength((int) count);
          List<Object> out = new ArrayList<>((int) count);
          long current = start;
          for (long i = 0; i < count; i++) {
            ctx.chargeSteps(1);
            out.add(BigDecimal.valueOf(current));
            current += step;
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction chunk() {
    FunctionSignature sig =
        new FunctionSignature(
            "chunk",
            ARRAY,
            List.of(required("items", ValueType.ARRAY), required("size", NUMBER)),
            Set.of(ValueType.ARRAY),
            "Splits items into consecutive chunks of at most size elements (size >= 1).",
            "chunk([1, 2, 3, 4, 5], 2)",
            "[[1,2],[3,4],[5]]");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          int size = requireInt(sig, args, 1);
          if (size < 1) {
            throw new FunctionException("chunk: size must be >= 1");
          }
          if (items.isEmpty()) {
            return List.of();
          }
          int numChunks = (items.size() + size - 1) / size;
          ctx.checkArrayLength(numChunks);
          List<Object> out = new ArrayList<>(numChunks);
          for (int i = 0; i < items.size(); i += size) {
            int end = Math.min(i + size, items.size());
            List<Object> part = new ArrayList<>(end - i);
            for (int j = i; j < end; j++) {
              ctx.chargeSteps(1);
              part.add(normalize(items.get(j)));
            }
            out.add(Collections.unmodifiableList(part));
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction groupBy() {
    FunctionSignature sig =
        new FunctionSignature(
            "groupBy",
            ARRAY,
            List.of(required("items", ValueType.ARRAY), lambda("keyFn", 2)),
            Set.of(OBJECT),
            "Groups items into an object keyed by the text form of keyFn(item, index).",
            "groupBy([{k: 'a', v: 1}, {k: 'a', v: 2}], x => x.k)",
            "{\"a\":[{\"k\":\"a\",\"v\":1},{\"k\":\"a\",\"v\":2}]}");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          LambdaValue keyFn = requireLambda(sig, args, 1);
          Map<String, List<Object>> groups = new LinkedHashMap<>();
          for (int i = 0; i < items.size(); i++) {
            ctx.chargeSteps(1);
            Object item = normalize(items.get(i));
            String key = toText(keyFn.apply(item, BigDecimal.valueOf(i)), ctx);
            List<Object> bucket = groups.get(key);
            if (bucket == null) {
              ctx.checkObjectEntries(groups.size() + 1);
              bucket = new ArrayList<>();
              groups.put(key, bucket);
            }
            ctx.checkArrayLength(bucket.size() + 1);
            bucket.add(item);
          }
          Map<String, Object> out = new LinkedHashMap<>(groups.size());
          for (Map.Entry<String, List<Object>> e : groups.entrySet()) {
            out.put(e.getKey(), Collections.unmodifiableList(e.getValue()));
          }
          return Collections.unmodifiableMap(out);
        });
  }

  private static ExpressionFunction reverse() {
    FunctionSignature sig =
        new FunctionSignature(
            "reverse",
            ARRAY,
            List.of(required("items", ValueType.ARRAY)),
            Set.of(ValueType.ARRAY),
            "Returns a new array with elements in reverse order.",
            "reverse([1, 2, 3])",
            "[3,2,1]");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          ctx.checkArrayLength(items.size());
          List<Object> out = new ArrayList<>(items.size());
          for (int i = items.size() - 1; i >= 0; i--) {
            ctx.chargeSteps(1);
            out.add(normalize(items.get(i)));
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction concat() {
    FunctionSignature sig =
        new FunctionSignature(
            "concat",
            ARRAY,
            List.of(
                required("first", ValueType.ARRAY),
                required("second", ValueType.ARRAY),
                variadic("more", ValueType.ARRAY)),
            Set.of(ValueType.ARRAY),
            "Concatenates two or more arrays into a new array.",
            "concat([1, 2], [3, 4])",
            "[1,2,3,4]");
    return fn(
        sig,
        (args, ctx) -> {
          long total = 0;
          List<List<?>> arrays = new ArrayList<>(args.size());
          for (int i = 0; i < args.size(); i++) {
            List<?> arr = requireArray(sig, args, i);
            total += arr.size();
            if (total > Integer.MAX_VALUE) {
              ctx.checkArrayLength(Integer.MAX_VALUE);
            }
            ctx.checkArrayLength((int) total);
            arrays.add(arr);
          }
          List<Object> out = new ArrayList<>((int) total);
          for (List<?> arr : arrays) {
            for (Object item : arr) {
              ctx.chargeSteps(1);
              out.add(normalize(item));
            }
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction indexOf() {
    FunctionSignature sig =
        new FunctionSignature(
            "indexOf",
            ARRAY,
            List.of(required("items", ValueType.ARRAY), required("value", ANY)),
            Set.of(NUMBER),
            "Returns the index of value in items using deep equality, or -1 if not found.",
            "indexOf(['a', 'b', 'c'], 'b')",
            "1");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          Object target = normalize(args.get(1));
          for (int i = 0; i < items.size(); i++) {
            ctx.chargeSteps(1);
            if (deepEquals(items.get(i), target, ctx)) {
              return BigDecimal.valueOf(i);
            }
          }
          return BigDecimal.valueOf(-1);
        });
  }
}
