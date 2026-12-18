package io.flowloom.expression.functions;

import static io.flowloom.expression.FunctionCategory.OBJECT;
import static io.flowloom.expression.ParamSpec.optional;
import static io.flowloom.expression.ParamSpec.required;
import static io.flowloom.expression.ParamSpec.variadic;
import static io.flowloom.expression.ValueType.ANY;
import static io.flowloom.expression.ValueType.ARRAY;
import static io.flowloom.expression.ValueType.BOOLEAN;
import static io.flowloom.expression.ValueType.NULL;
import static io.flowloom.expression.ValueType.STRING;
import static io.flowloom.expression.functions.FnSupport.fn;
import static io.flowloom.expression.functions.FnSupport.normalize;
import static io.flowloom.expression.functions.FnSupport.requireArray;
import static io.flowloom.expression.functions.FnSupport.requireObject;
import static io.flowloom.expression.functions.FnSupport.requireString;

import io.flowloom.expression.ExpressionFunction;
import io.flowloom.expression.FunctionException;
import io.flowloom.expression.FunctionSignature;
import io.flowloom.expression.ValueType;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

final class ObjectFunctions {

  private ObjectFunctions() {}

  static List<ExpressionFunction> all() {
    return List.of(keys(), values(), entries(), pick(), omit(), merge(), has(), get());
  }

  private static ExpressionFunction keys() {
    FunctionSignature sig =
        new FunctionSignature(
            "keys",
            OBJECT,
            List.of(required("obj", ValueType.OBJECT)),
            Set.of(ARRAY),
            "Returns an array of the object's keys in insertion order.",
            "keys({a: 1, b: 2})",
            "[\"a\",\"b\"]");
    return fn(
        sig,
        (args, ctx) -> {
          Map<?, ?> map = requireObject(sig, args, 0);
          ctx.checkArrayLength(map.size());
          List<Object> out = new ArrayList<>(map.size());
          for (Object k : map.keySet()) {
            ctx.chargeSteps(1);
            if (!(k instanceof String s)) {
              throw new FunctionException("keys: object keys must be strings");
            }
            out.add(s);
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction values() {
    FunctionSignature sig =
        new FunctionSignature(
            "values",
            OBJECT,
            List.of(required("obj", ValueType.OBJECT)),
            Set.of(ARRAY),
            "Returns an array of the object's values in insertion order.",
            "values({a: 1, b: 2})",
            "[1,2]");
    return fn(
        sig,
        (args, ctx) -> {
          Map<?, ?> map = requireObject(sig, args, 0);
          ctx.checkArrayLength(map.size());
          List<Object> out = new ArrayList<>(map.size());
          for (Object v : map.values()) {
            ctx.chargeSteps(1);
            out.add(normalize(v));
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction entries() {
    FunctionSignature sig =
        new FunctionSignature(
            "entries",
            OBJECT,
            List.of(required("obj", ValueType.OBJECT)),
            Set.of(ARRAY),
            "Returns an array of {key, value} objects for each entry.",
            "entries({a: 1})",
            "[{\"key\":\"a\",\"value\":1}]");
    return fn(
        sig,
        (args, ctx) -> {
          Map<?, ?> map = requireObject(sig, args, 0);
          ctx.checkArrayLength(map.size());
          List<Object> out = new ArrayList<>(map.size());
          for (Map.Entry<?, ?> e : map.entrySet()) {
            ctx.chargeSteps(1);
            if (!(e.getKey() instanceof String key)) {
              throw new FunctionException("entries: object keys must be strings");
            }
            Map<String, Object> pair = new LinkedHashMap<>(2);
            pair.put("key", key);
            pair.put("value", normalize(e.getValue()));
            out.add(Collections.unmodifiableMap(pair));
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction pick() {
    FunctionSignature sig =
        new FunctionSignature(
            "pick",
            OBJECT,
            List.of(required("obj", ValueType.OBJECT), required("keys", ARRAY)),
            Set.of(ValueType.OBJECT),
            "Returns a new object containing only the specified keys.",
            "pick({a: 1, b: 2, c: 3}, ['a', 'c'])",
            "{\"a\":1,\"c\":3}");
    return fn(
        sig,
        (args, ctx) -> {
          Map<?, ?> map = requireObject(sig, args, 0);
          List<?> keyList = requireArray(sig, args, 1);
          Map<String, Object> out = new LinkedHashMap<>();
          for (Object k : keyList) {
            ctx.chargeSteps(1);
            if (!(k instanceof String key)) {
              throw new FunctionException(
                  "pick: keys array must contain strings, got " + FnSupport.typeName(k));
            }
            if (map.containsKey(key)) {
              ctx.checkObjectEntries(out.size() + 1);
              out.put(key, normalize(map.get(key)));
            }
          }
          return Collections.unmodifiableMap(out);
        });
  }

  private static ExpressionFunction omit() {
    FunctionSignature sig =
        new FunctionSignature(
            "omit",
            OBJECT,
            List.of(required("obj", ValueType.OBJECT), required("keys", ARRAY)),
            Set.of(ValueType.OBJECT),
            "Returns a new object with the specified keys removed.",
            "omit({a: 1, b: 2, c: 3}, ['b'])",
            "{\"a\":1,\"c\":3}");
    return fn(
        sig,
        (args, ctx) -> {
          Map<?, ?> map = requireObject(sig, args, 0);
          List<?> keyList = requireArray(sig, args, 1);
          Set<String> drop = new HashSet<>(keyList.size());
          for (Object k : keyList) {
            ctx.chargeSteps(1);
            if (!(k instanceof String key)) {
              throw new FunctionException(
                  "omit: keys array must contain strings, got " + FnSupport.typeName(k));
            }
            drop.add(key);
          }
          Map<String, Object> out = new LinkedHashMap<>();
          for (Map.Entry<?, ?> e : map.entrySet()) {
            ctx.chargeSteps(1);
            if (!(e.getKey() instanceof String key)) {
              throw new FunctionException("omit: object keys must be strings");
            }
            if (!drop.contains(key)) {
              ctx.checkObjectEntries(out.size() + 1);
              out.put(key, normalize(e.getValue()));
            }
          }
          return Collections.unmodifiableMap(out);
        });
  }

  private static ExpressionFunction merge() {
    FunctionSignature sig =
        new FunctionSignature(
            "merge",
            OBJECT,
            List.of(
                required("first", ValueType.OBJECT),
                required("second", ValueType.OBJECT),
                variadic("more", ValueType.OBJECT)),
            Set.of(ValueType.OBJECT),
            "Shallow-merges two or more objects into a new object; later keys win.",
            "merge({a: 1, b: 2}, {b: 3, c: 4})",
            "{\"a\":1,\"b\":3,\"c\":4}");
    return fn(
        sig,
        (args, ctx) -> {
          Map<String, Object> out = new LinkedHashMap<>();
          for (int i = 0; i < args.size(); i++) {
            Map<?, ?> map = requireObject(sig, args, i);
            for (Map.Entry<?, ?> e : map.entrySet()) {
              ctx.chargeSteps(1);
              if (!(e.getKey() instanceof String key)) {
                throw new FunctionException("merge: object keys must be strings");
              }
              if (!out.containsKey(key)) {
                ctx.checkObjectEntries(out.size() + 1);
              }
              out.put(key, normalize(e.getValue()));
            }
          }
          return Collections.unmodifiableMap(out);
        });
  }

  private static ExpressionFunction has() {
    FunctionSignature sig =
        new FunctionSignature(
            "has",
            OBJECT,
            List.of(required("obj", ValueType.OBJECT), required("key", STRING)),
            Set.of(BOOLEAN),
            "Returns true if obj contains key (even if its value is null).",
            "has({a: null}, 'a')",
            "true");
    return fn(
        sig,
        (args, ctx) -> {
          Map<?, ?> map = requireObject(sig, args, 0);
          String key = requireString(sig, args, 1);
          return map.containsKey(key);
        });
  }

  private static ExpressionFunction get() {
    FunctionSignature sig =
        new FunctionSignature(
            "get",
            OBJECT,
            List.of(
                required("obj", ValueType.OBJECT),
                required("path", STRING),
                optional("defaultValue", ANY)),
            Set.of(ANY, NULL),
            "Reads a nested value by path ('a.b[0].c'), returning defaultValue (default null) if missing.",
            "get({a: {b: [10, 20]}}, 'a.b[1]', 0)",
            "20");
    return fn(
        sig,
        (args, ctx) -> {
          Object current = requireObject(sig, args, 0);
          String path = requireString(sig, args, 1);
          Object defaultVal = args.size() >= 3 ? normalize(args.get(2)) : null;
          List<PathStep> steps = parsePath(path);
          for (PathStep step : steps) {
            ctx.chargeSteps(1);
            if (current == null) {
              return defaultVal;
            }
            if (step instanceof FieldStep(String name)) {
              if (!(current instanceof Map<?, ?> map) || !map.containsKey(name)) {
                return defaultVal;
              }
              current = normalize(map.get(name));
            } else if (step instanceof IndexStep(int index)) {
              if (!(current instanceof List<?> list)) {
                return defaultVal;
              }
              int resolved = index < 0 ? list.size() + index : index;
              if (resolved < 0 || resolved >= list.size()) {
                return defaultVal;
              }
              current = normalize(list.get(resolved));
            }
          }
          return current;
        });
  }

  private sealed interface PathStep permits FieldStep, IndexStep {}

  private record FieldStep(String name) implements PathStep {}

  private record IndexStep(int index) implements PathStep {}

  private static List<PathStep> parsePath(String path) {
    if (path.isEmpty()) {
      throw new FunctionException("get: path must not be empty");
    }
    List<PathStep> steps = new ArrayList<>();
    int i = 0;
    int len = path.length();
    while (i < len) {
      char c = path.charAt(i);
      if (c == '.') {
        if (i == 0 || i + 1 >= len) {
          throw new FunctionException("get: invalid path '" + path + "'");
        }
        i++;
        int start = i;
        i = readIdentifier(path, i);
        if (i == start) {
          throw new FunctionException("get: invalid path '" + path + "'");
        }
        steps.add(new FieldStep(path.substring(start, i)));
      } else if (c == '[') {
        i++;
        int start = i;
        if (i < len && path.charAt(i) == '-') {
          i++;
        }
        int digitsStart = i;
        while (i < len && path.charAt(i) >= '0' && path.charAt(i) <= '9') {
          i++;
        }
        if (i == digitsStart || i >= len || path.charAt(i) != ']') {
          throw new FunctionException("get: invalid path '" + path + "'");
        }
        int idx;
        try {
          idx = Integer.parseInt(path.substring(start, i));
        } catch (NumberFormatException e) {
          throw new FunctionException("get: invalid path '" + path + "'");
        }
        i++; // ']'
        steps.add(new IndexStep(idx));
      } else if (i == 0) {
        int start = i;
        i = readIdentifier(path, i);
        if (i == start) {
          throw new FunctionException("get: invalid path '" + path + "'");
        }
        steps.add(new FieldStep(path.substring(start, i)));
      } else {
        throw new FunctionException("get: invalid path '" + path + "'");
      }
    }
    return steps;
  }

  private static int readIdentifier(String path, int pos) {
    int len = path.length();
    if (pos >= len) {
      return pos;
    }
    char first = path.charAt(pos);
    if (!(Character.isLetter(first) || first == '_')) {
      return pos;
    }
    int i = pos + 1;
    while (i < len && (Character.isLetterOrDigit(path.charAt(i)) || path.charAt(i) == '_')) {
      i++;
    }
    return i;
  }
}
