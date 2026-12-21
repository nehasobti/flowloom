package io.flowloom.expression.types;

import io.flowloom.expression.BinaryOp;
import io.flowloom.expression.Expr;
import io.flowloom.expression.ExpressionFunction;
import io.flowloom.expression.FunctionRegistry;
import io.flowloom.expression.FunctionSignature;
import io.flowloom.expression.ParamSpec;
import io.flowloom.expression.Root;
import io.flowloom.expression.Segment;
import io.flowloom.expression.Span;
import io.flowloom.expression.Template;
import io.flowloom.expression.UnaryOp;
import io.flowloom.expression.ValueType;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Static type checker for parsed Flowloom templates and expressions.
 *
 * <p>Only reports an error when failure is certain; {@link Type.Any} never produces an error.
 */
public final class TypeChecker {

  private static final int MAX_KNOWN_FIELDS_IN_MESSAGE = 10;
  private static final int MAX_SUGGESTION_DISTANCE = 2;

  private final TypeEnvironment env;
  private final FunctionRegistry functions;
  private final List<TypeDiagnostic> diagnostics = new ArrayList<>();

  private TypeChecker(TypeEnvironment env, FunctionRegistry functions) {
    this.env = env;
    this.functions = functions;
  }

  public static List<TypeDiagnostic> check(
      Template template, TypeEnvironment env, FunctionRegistry functions) {
    Objects.requireNonNull(template, "template must not be null");
    Objects.requireNonNull(env, "env must not be null");
    Objects.requireNonNull(functions, "functions must not be null");

    TypeChecker checker = new TypeChecker(env, functions);
    for (Segment segment : template.segments()) {
      if (segment instanceof Segment.ExpressionSegment es) {
        checker.checkExpr(es.expr(), Map.of());
      }
    }
    return Collections.unmodifiableList(checker.diagnostics);
  }

  public static List<TypeDiagnostic> check(
      Expr expr, TypeEnvironment env, FunctionRegistry functions) {
    Objects.requireNonNull(expr, "expr must not be null");
    Objects.requireNonNull(env, "env must not be null");
    Objects.requireNonNull(functions, "functions must not be null");

    TypeChecker checker = new TypeChecker(env, functions);
    checker.checkExpr(expr, Map.of());
    return Collections.unmodifiableList(checker.diagnostics);
  }

  private Type checkExpr(Expr expr, Map<String, Type> locals) {
    return switch (expr) {
      case Expr.NumberLiteral ignored -> Type.num();
      case Expr.StringLiteral ignored -> Type.str();
      case Expr.BooleanLiteral ignored -> Type.bool();
      case Expr.NullLiteral ignored -> Type.nullType();
      case Expr.RootRef r -> rootType(r.root());
      case Expr.Identifier id -> locals.getOrDefault(id.name(), Type.any());
      case Expr.ArrayLiteral arr -> checkArrayLiteral(arr, locals);
      case Expr.ObjectLiteral obj -> checkObjectLiteral(obj, locals);
      case Expr.Member m -> checkMember(m, locals);
      case Expr.Index idx -> checkIndex(idx, locals);
      case Expr.Slice sl -> checkSlice(sl, locals);
      case Expr.Call c -> checkCall(c, locals);
      case Expr.Lambda l -> {
        addError(l.span(), "Lambda cannot be used outside a function call");
        yield Type.any();
      }
      case Expr.Unary u -> checkUnary(u, locals);
      case Expr.Binary b -> checkBinary(b, locals);
      case Expr.Conditional c -> checkConditional(c, locals);
    };
  }

  private Type rootType(Root root) {
    return switch (root) {
      case JSON -> env.json();
      case TRIGGER -> env.trigger();
      case RUN -> TypeEnvironment.RUN_TYPE;
      case ENV, VARS -> TypeEnvironment.EMPTY_CLOSED_OBJ;
      case NODE -> {
        Map<String, Type> entries = new LinkedHashMap<>();
        for (Map.Entry<String, Type> entry : env.nodeOutputsByName().entrySet()) {
          entries.put(entry.getKey(), Type.closedObj(Map.of("json", entry.getValue())));
        }
        yield Type.closedObj(entries);
      }
    };
  }

  private Type checkArrayLiteral(Expr.ArrayLiteral arr, Map<String, Type> locals) {
    Type common = null;
    for (Expr element : arr.elements()) {
      Type t = checkExpr(element, locals);
      if (common == null) {
        common = t;
      } else if (!common.equals(t)) {
        common = Type.any();
      }
    }
    return Type.arr(common == null ? Type.any() : common);
  }

  private Type checkObjectLiteral(Expr.ObjectLiteral obj, Map<String, Type> locals) {
    Map<String, Type> fields = new LinkedHashMap<>();
    for (Expr.ObjectLiteral.Entry entry : obj.entries()) {
      fields.put(entry.key(), checkExpr(entry.value(), locals));
    }
    return Type.closedObj(fields);
  }

  private Type checkMember(Expr.Member m, Map<String, Type> locals) {
    Span nameSpan = fieldNameSpan(m);

    if (m.target() instanceof Expr.RootRef r && r.root() == Root.NODE) {
      Type stepOutput = env.nodeOutputsByName().get(m.name());
      if (stepOutput == null) {
        addError(nameSpan, "No step named '" + m.name() + "' before this step");
        return Type.any();
      }
      return Type.closedObj(Map.of("json", stepOutput));
    }

    Type targetType = checkExpr(m.target(), locals);
    return switch (targetType) {
      case Type.Any ignored -> Type.any();
      case Type.Null ignored -> {
        if (m.nullSafe()) {
          yield Type.nullType();
        }
        addError(nameSpan, "Cannot read '" + m.name() + "' of null");
        yield Type.any();
      }
      case Type.Str ignored -> {
        addError(nameSpan, "Cannot read '" + m.name() + "' of text");
        yield Type.any();
      }
      case Type.Num ignored -> {
        addError(nameSpan, "Cannot read '" + m.name() + "' of number");
        yield Type.any();
      }
      case Type.Bool ignored -> {
        addError(nameSpan, "Cannot read '" + m.name() + "' of true-false");
        yield Type.any();
      }
      case Type.Arr ignored -> {
        addError(nameSpan, "Cannot read '" + m.name() + "' of list");
        yield Type.any();
      }
      case Type.Obj(Map<String, Type> fields, boolean open) -> {
        if (fields.containsKey(m.name())) {
          yield fields.get(m.name());
        }
        if (open) {
          yield Type.any();
        }
        addError(nameSpan, unknownFieldMessage(m.name(), fields.keySet()));
        yield Type.any();
      }
    };
  }

  private Type checkIndex(Expr.Index idx, Map<String, Type> locals) {
    if (idx.target() instanceof Expr.RootRef r
        && r.root() == Root.NODE
        && idx.index() instanceof Expr.StringLiteral lit) {
      Type stepOutput = env.nodeOutputsByName().get(lit.value());
      if (stepOutput == null) {
        addError(lit.span(), "No step named '" + lit.value() + "' before this step");
        return Type.any();
      }
      return Type.closedObj(Map.of("json", stepOutput));
    }

    Type targetType = checkExpr(idx.target(), locals);
    Type indexType = checkExpr(idx.index(), locals);

    return switch (targetType) {
      case Type.Any ignored -> Type.any();
      case Type.Null ignored -> {
        if (idx.nullSafe()) {
          yield Type.nullType();
        }
        addError(idx.span(), "Cannot index null");
        yield Type.any();
      }
      case Type.Num ignored -> {
        addError(idx.span(), "Cannot index number");
        yield Type.any();
      }
      case Type.Bool ignored -> {
        addError(idx.span(), "Cannot index true-false");
        yield Type.any();
      }
      case Type.Str ignored -> {
        if (!(indexType instanceof Type.Any) && !(indexType instanceof Type.Num)) {
          addError(idx.index().span(), "Text index must be a number, got " + indexType.gotName());
        }
        yield Type.str();
      }
      case Type.Arr(Type elementType) -> {
        if (!(indexType instanceof Type.Any) && !(indexType instanceof Type.Num)) {
          addError(idx.index().span(), "List index must be a number, got " + indexType.gotName());
        }
        yield elementType;
      }
      case Type.Obj(Map<String, Type> fields, boolean open) -> {
        if (!(indexType instanceof Type.Any) && !(indexType instanceof Type.Str)) {
          addError(idx.index().span(), "Object key must be text, got " + indexType.gotName());
          yield Type.any();
        }
        if (idx.index() instanceof Expr.StringLiteral lit) {
          if (fields.containsKey(lit.value())) {
            yield fields.get(lit.value());
          }
          if (open) {
            yield Type.any();
          }
          addError(lit.span(), unknownFieldMessage(lit.value(), fields.keySet()));
          yield Type.any();
        }
        yield Type.any();
      }
    };
  }

  private Type checkSlice(Expr.Slice sl, Map<String, Type> locals) {
    Type targetType = checkExpr(sl.target(), locals);
    if (sl.from() != null) {
      Type fromType = checkExpr(sl.from(), locals);
      if (!(fromType instanceof Type.Any) && !(fromType instanceof Type.Num)) {
        addError(sl.from().span(), "Slice start must be a number, got " + fromType.gotName());
      }
    }
    if (sl.to() != null) {
      Type toType = checkExpr(sl.to(), locals);
      if (!(toType instanceof Type.Any) && !(toType instanceof Type.Num)) {
        addError(sl.to().span(), "Slice end must be a number, got " + toType.gotName());
      }
    }
    return switch (targetType) {
      case Type.Any ignored -> Type.any();
      case Type.Str ignored -> Type.str();
      case Type.Arr a -> a;
      case Type.Null ignored -> {
        if (sl.nullSafe()) {
          yield Type.nullType();
        }
        addError(sl.span(), "Cannot slice null");
        yield Type.any();
      }
      default -> {
        addError(sl.span(), "Cannot slice " + targetType.readOfName());
        yield Type.any();
      }
    };
  }

  private Type checkCall(Expr.Call call, Map<String, Type> locals) {
    Optional<ExpressionFunction> found = functions.find(call.name());
    if (found.isEmpty()) {
      int nameEnd = Math.min(call.span().end(), call.span().start() + call.name().length());
      String suggestion = findClosestFunction(call.name());
      String msg =
          suggestion != null
              ? "Unknown function '" + call.name() + "'. Did you mean '" + suggestion + "'?"
              : "Unknown function '" + call.name() + "'";
      addError(call.span().start(), nameEnd, msg);
      for (Expr arg : call.args()) {
        if (!(arg instanceof Expr.Lambda)) {
          checkExpr(arg, locals);
        }
      }
      return Type.any();
    }

    FunctionSignature sig = found.get().signature();
    List<Expr> args = call.args();
    int minArgs = sig.minArgs();
    int maxArgs = sig.maxArgs();
    if (args.size() < minArgs) {
      String msg =
          minArgs == maxArgs
              ? sig.name()
                  + "() expects "
                  + minArgs
                  + (minArgs == 1 ? " argument" : " arguments")
                  + ", got "
                  + args.size()
              : sig.name()
                  + "() expects at least "
                  + minArgs
                  + (minArgs == 1 ? " argument" : " arguments")
                  + ", got "
                  + args.size();
      addError(call.span(), msg);
    } else if (args.size() > maxArgs) {
      String msg =
          minArgs == maxArgs
              ? sig.name()
                  + "() expects "
                  + maxArgs
                  + (maxArgs == 1 ? " argument" : " arguments")
                  + ", got "
                  + args.size()
              : sig.name()
                  + "() expects at most "
                  + maxArgs
                  + (maxArgs == 1 ? " argument" : " arguments")
                  + ", got "
                  + args.size();
      addError(call.span(), msg);
    }

    for (int i = 0; i < args.size(); i++) {
      Expr arg = args.get(i);
      ParamSpec param = paramAt(sig, i);
      if (param == null) {
        if (!(arg instanceof Expr.Lambda)) {
          checkExpr(arg, locals);
        }
        continue;
      }

      if (param.types().contains(ValueType.LAMBDA)) {
        if (arg instanceof Expr.Lambda lambda) {
          if (lambda.params().isEmpty() || lambda.params().size() > param.lambdaParams()) {
            addError(
                lambda.span(),
                sig.name()
                    + "() expects a lambda with at most "
                    + param.lambdaParams()
                    + (param.lambdaParams() == 1 ? " parameter" : " parameters")
                    + ", got "
                    + lambda.params().size());
          }
          Map<String, Type> nestedLocals = new HashMap<>(locals);
          for (String p : lambda.params()) {
            nestedLocals.put(p, Type.any());
          }
          checkExpr(lambda.body(), nestedLocals);
        } else {
          checkExpr(arg, locals);
          addError(arg.span(), sig.name() + "() expects a lambda");
        }
        continue;
      }

      Type argType = checkExpr(arg, locals);
      if (!matchesParam(argType, param.types())) {
        addError(
            arg.span(),
            sig.name()
                + "() expects "
                + formatExpectedTypes(param.types())
                + ", got "
                + argType.gotName());
      }
    }

    return returnTypeOf(sig.returns());
  }

  private Type checkUnary(Expr.Unary u, Map<String, Type> locals) {
    Type operand = checkExpr(u.operand(), locals);
    if (u.op() == UnaryOp.NOT) {
      return Type.bool();
    }
    if (!(operand instanceof Type.Any) && !(operand instanceof Type.Num)) {
      addError(u.operand().span(), "Cannot negate " + operand.readOfName());
    }
    return Type.num();
  }

  private Type checkBinary(Expr.Binary b, Map<String, Type> locals) {
    Type left = checkExpr(b.left(), locals);
    Type right = checkExpr(b.right(), locals);
    BinaryOp op = b.op();

    if (op == BinaryOp.AND || op == BinaryOp.OR || op == BinaryOp.EQ || op == BinaryOp.NEQ) {
      return Type.bool();
    }
    if (op == BinaryOp.COALESCE) {
      if (left instanceof Type.Null) {
        return right;
      }
      if (!(left instanceof Type.Any)) {
        return left;
      }
      return Type.any();
    }
    if (op == BinaryOp.ADD) {
      return checkAdd(b, left, right);
    }
    if (op == BinaryOp.SUB || op == BinaryOp.MUL || op == BinaryOp.DIV || op == BinaryOp.MOD) {
      if (!(left instanceof Type.Any) && !(left instanceof Type.Num)) {
        addError(
            b.left().span(),
            "Operator '" + op.symbol() + "' requires a number, got " + left.gotName());
      }
      if (!(right instanceof Type.Any) && !(right instanceof Type.Num)) {
        addError(
            b.right().span(),
            "Operator '" + op.symbol() + "' requires a number, got " + right.gotName());
      }
      return Type.num();
    }

    // Comparison: <, <=, >, >= (Num-Num or Str-Str only)
    boolean leftValid =
        left instanceof Type.Any || left instanceof Type.Num || left instanceof Type.Str;
    boolean rightValid =
        right instanceof Type.Any || right instanceof Type.Num || right instanceof Type.Str;
    if (!leftValid) {
      addError(
          b.left().span(), "Cannot compare " + left.readOfName() + " with '" + op.symbol() + "'");
    }
    if (!rightValid) {
      addError(
          b.right().span(), "Cannot compare " + right.readOfName() + " with '" + op.symbol() + "'");
    }
    if ((left instanceof Type.Num && right instanceof Type.Str)
        || (left instanceof Type.Str && right instanceof Type.Num)) {
      addError(
          b.span(),
          "Cannot compare "
              + left.readOfName()
              + " and "
              + right.readOfName()
              + " with '"
              + op.symbol()
              + "'");
    }
    return Type.bool();
  }

  private Type checkAdd(Expr.Binary b, Type left, Type right) {
    if (left instanceof Type.Num && right instanceof Type.Num) {
      return Type.num();
    }
    // Arrays and objects can never be used with '+' (neither addition nor string concatenation).
    if (left instanceof Type.Arr || left instanceof Type.Obj) {
      addError(b.left().span(), "Cannot apply '+' to " + left.readOfName());
      return Type.any();
    }
    if (right instanceof Type.Arr || right instanceof Type.Obj) {
      addError(b.right().span(), "Cannot apply '+' to " + right.readOfName());
      return Type.any();
    }
    if (left instanceof Type.Str || right instanceof Type.Str) {
      return Type.str();
    }
    if (left instanceof Type.Any || right instanceof Type.Any) {
      return Type.any();
    }
    addError(b.span(), "Cannot apply '+' to " + left.readOfName() + " and " + right.readOfName());
    return Type.any();
  }

  private Type checkConditional(Expr.Conditional c, Map<String, Type> locals) {
    checkExpr(c.test(), locals);
    Type thenType = checkExpr(c.thenBranch(), locals);
    Type elseType = checkExpr(c.elseBranch(), locals);
    return thenType.equals(elseType) ? thenType : Type.any();
  }

  private static Span fieldNameSpan(Expr.Member m) {
    int end = m.span().end();
    int start = Math.max(m.span().start(), end - m.name().length());
    return new Span(start, end, m.span().line(), m.span().column());
  }

  private static String unknownFieldMessage(String name, Set<String> known) {
    if (known.isEmpty()) {
      return "Field '" + name + "' does not exist";
    }
    String list =
        known.stream()
            .sorted()
            .limit(MAX_KNOWN_FIELDS_IN_MESSAGE)
            .collect(Collectors.joining(", "));
    return "Field '" + name + "' does not exist. Known fields: " + list;
  }

  private static ParamSpec paramAt(FunctionSignature sig, int index) {
    List<ParamSpec> params = sig.params();
    if (index < params.size()) {
      return params.get(index);
    }
    if (!params.isEmpty() && params.getLast().variadic()) {
      return params.getLast();
    }
    return null;
  }

  private static boolean matchesParam(Type actual, Set<ValueType> expected) {
    if (actual instanceof Type.Any || expected.contains(ValueType.ANY)) {
      return true;
    }
    return switch (actual) {
      case Type.Null ignored -> expected.contains(ValueType.NULL);
      case Type.Bool ignored -> expected.contains(ValueType.BOOLEAN);
      case Type.Num ignored -> expected.contains(ValueType.NUMBER);
      case Type.Str ignored -> expected.contains(ValueType.STRING);
      case Type.Arr ignored -> expected.contains(ValueType.ARRAY);
      case Type.Obj ignored -> expected.contains(ValueType.OBJECT);
      case Type.Any ignored -> true;
    };
  }

  private static String formatExpectedTypes(Set<ValueType> types) {
    return types.stream()
        .sorted(Comparator.comparingInt(Enum::ordinal))
        .map(TypeChecker::expectedTypeLabel)
        .collect(Collectors.joining(" or "));
  }

  private static String expectedTypeLabel(ValueType vt) {
    return switch (vt) {
      case ANY -> "any value";
      case NULL -> "null";
      case BOOLEAN -> "true/false";
      case NUMBER -> "a number";
      case STRING -> "text";
      case ARRAY -> "a list";
      case OBJECT -> "an object";
      case LAMBDA -> "a lambda";
    };
  }

  private static Type returnTypeOf(Set<ValueType> returns) {
    if (returns.size() != 1) {
      return Type.any();
    }
    ValueType only = returns.iterator().next();
    return switch (only) {
      case STRING -> Type.str();
      case NUMBER -> Type.num();
      case BOOLEAN -> Type.bool();
      case NULL -> Type.nullType();
      case ARRAY -> Type.arr(Type.any());
      case OBJECT -> Type.openObj();
      case ANY, LAMBDA -> Type.any();
    };
  }

  private String findClosestFunction(String target) {
    String lowerTarget = target.toLowerCase(Locale.ROOT);
    String best = null;
    int bestDist = MAX_SUGGESTION_DISTANCE + 1;
    for (String candidate : functions.asMap().keySet()) {
      int dist = levenshtein(lowerTarget, candidate.toLowerCase(Locale.ROOT));
      if (dist < bestDist || (dist == bestDist && best != null && candidate.compareTo(best) < 0)) {
        bestDist = dist;
        best = candidate;
      }
    }
    return bestDist <= MAX_SUGGESTION_DISTANCE ? best : null;
  }

  private static int levenshtein(String a, String b) {
    int m = a.length();
    int n = b.length();
    int[] prev = new int[n + 1];
    int[] curr = new int[n + 1];
    for (int j = 0; j <= n; j++) {
      prev[j] = j;
    }
    for (int i = 1; i <= m; i++) {
      curr[0] = i;
      for (int j = 1; j <= n; j++) {
        int cost = a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1;
        curr[j] = Math.min(Math.min(curr[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost);
      }
      int[] tmp = prev;
      prev = curr;
      curr = tmp;
    }
    return prev[n];
  }

  private void addError(Span span, String message) {
    addError(span.start(), span.end(), message);
  }

  private void addError(int start, int end, String message) {
    diagnostics.add(new TypeDiagnostic(start, end, message));
  }
}
