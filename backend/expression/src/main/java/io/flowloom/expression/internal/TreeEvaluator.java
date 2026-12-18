package io.flowloom.expression.internal;

import io.flowloom.expression.AstPrinter;
import io.flowloom.expression.BinaryOp;
import io.flowloom.expression.CallContext;
import io.flowloom.expression.EvalResult;
import io.flowloom.expression.EvaluationContext;
import io.flowloom.expression.EvaluationError;
import io.flowloom.expression.EvaluationErrorCode;
import io.flowloom.expression.EvaluationLimits;
import io.flowloom.expression.Expr;
import io.flowloom.expression.ExpressionFunction;
import io.flowloom.expression.FunctionException;
import io.flowloom.expression.LambdaValue;
import io.flowloom.expression.Segment;
import io.flowloom.expression.Span;
import io.flowloom.expression.Template;
import io.flowloom.expression.UnaryOp;
import java.math.BigDecimal;
import java.time.Clock;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Tree-walking evaluator for Flowloom expressions and templates with strict resource limits. */
public final class TreeEvaluator {

  private static final int MAX_EQUALITY_DEPTH = 128;

  private final EvaluationContext ctx;
  private final EvaluationLimits limits;
  private final String sourceText;
  private final int sourceBaseOffset;
  private int stepsUsed = 0;

  private TreeEvaluator(EvaluationContext ctx, String sourceText, int sourceBaseOffset) {
    this.ctx = ctx;
    this.limits = ctx.limits();
    this.sourceText = sourceText;
    this.sourceBaseOffset = sourceBaseOffset;
  }

  public static EvalResult evaluate(Expr expr, String source, EvaluationContext ctx) {
    TreeEvaluator evaluator = new TreeEvaluator(ctx, source, 0);
    try {
      Object result = evaluator.eval(expr, Map.of());
      return EvalResult.ok(result);
    } catch (EvalAbortException e) {
      return EvalResult.failure(e.error());
    } catch (RuntimeException e) {
      return EvalResult.failure(
          new EvaluationError(
              EvaluationErrorCode.INTERNAL_ERROR,
              "Expression could not be evaluated",
              expr.span()));
    }
  }

  public static EvalResult render(Template template, EvaluationContext ctx) {
    if (template.isSingleExpression()) {
      for (Segment segment : template.segments()) {
        if (segment instanceof Segment.ExpressionSegment es) {
          TreeEvaluator evaluator = new TreeEvaluator(ctx, es.source(), es.span().start() + 2);
          try {
            return EvalResult.ok(evaluator.eval(es.expr(), Map.of()));
          } catch (EvalAbortException e) {
            return EvalResult.failure(e.error());
          } catch (RuntimeException e) {
            return EvalResult.failure(
                new EvaluationError(
                    EvaluationErrorCode.INTERNAL_ERROR,
                    "Expression could not be evaluated",
                    es.span()));
          }
        }
      }
    }

    StringBuilder sb = new StringBuilder();
    int totalSteps = 0;
    for (Segment segment : template.segments()) {
      switch (segment) {
        case Segment.TextSegment ts -> {
          if (sb.length() + ts.text().length() > ctx.limits().maxStringLength()) {
            return EvalResult.failure(
                new EvaluationError(
                    EvaluationErrorCode.STRING_TOO_LONG,
                    "Result string exceeds maximum length of " + ctx.limits().maxStringLength(),
                    ts.span()));
          }
          sb.append(ts.text());
        }
        case Segment.ExpressionSegment es -> {
          TreeEvaluator evaluator = new TreeEvaluator(ctx, es.source(), es.span().start() + 2);
          evaluator.stepsUsed = totalSteps;
          try {
            Object val = evaluator.eval(es.expr(), Map.of());
            String piece = evaluator.renderValue(val, es.span());
            evaluator.checkStringLengthAt(sb.length() + piece.length(), es.span());
            sb.append(piece);
            totalSteps = evaluator.stepsUsed;
          } catch (EvalAbortException e) {
            return EvalResult.failure(e.error());
          } catch (RuntimeException e) {
            return EvalResult.failure(
                new EvaluationError(
                    EvaluationErrorCode.INTERNAL_ERROR,
                    "Expression could not be evaluated",
                    es.span()));
          }
        }
      }
    }
    return EvalResult.ok(sb.toString());
  }

  void chargeStepsAt(int steps, Span span) {
    if (steps < 0) {
      throw new IllegalArgumentException("steps must be >= 0");
    }
    if (steps > limits.maxSteps() - stepsUsed) {
      stepsUsed = limits.maxSteps();
      throw new EvalAbortException(
          EvaluationErrorCode.STEP_LIMIT,
          "Expression exceeded maximum step limit of " + limits.maxSteps(),
          span);
    }
    stepsUsed += steps;
  }

  void checkStringLengthAt(int length, Span span) {
    if (length > limits.maxStringLength()) {
      throw new EvalAbortException(
          EvaluationErrorCode.STRING_TOO_LONG,
          "String exceeds maximum length of " + limits.maxStringLength(),
          span);
    }
  }

  void checkArrayLengthAt(int length, Span span) {
    if (length > limits.maxArrayLength()) {
      throw new EvalAbortException(
          EvaluationErrorCode.VALUE_TOO_LARGE,
          "Array exceeds maximum length of " + limits.maxArrayLength(),
          span);
    }
  }

  void checkObjectEntriesAt(int size, Span span) {
    if (size > limits.maxObjectEntries()) {
      throw new EvalAbortException(
          EvaluationErrorCode.VALUE_TOO_LARGE,
          "Object exceeds maximum size of " + limits.maxObjectEntries() + " entries",
          span);
    }
  }

  private String sourceOf(Expr expr) {
    if (sourceText != null) {
      int relStart = expr.span().start() - sourceBaseOffset;
      int relEnd = expr.span().end() - sourceBaseOffset;
      if (relStart >= 0 && relEnd >= relStart && relEnd <= sourceText.length()) {
        return ValueOps.truncate(sourceText.substring(relStart, relEnd));
      }
    }
    return ValueOps.truncate(AstPrinter.printSource(expr));
  }

  private String renderValue(Object value, Span span) {
    if (value == null) {
      return "";
    }
    if (value instanceof String s) {
      checkStringLengthAt(s.length(), span);
      return s;
    }
    if (value instanceof BigDecimal bd) {
      return bd.toPlainString();
    }
    if (value instanceof Boolean b) {
      return Boolean.toString(b);
    }
    return CompactJsonWriter.write(value, this, span);
  }

  private Object eval(Expr expr, Map<String, Object> env) {
    chargeStepsAt(1, expr.span());
    return switch (expr) {
      case Expr.NumberLiteral n -> ValueOps.normalizeNumber(n.value(), n.span());
      case Expr.StringLiteral s -> {
        checkStringLengthAt(s.value().length(), s.span());
        yield s.value();
      }
      case Expr.BooleanLiteral b -> b.value();
      case Expr.NullLiteral ignored -> null;
      case Expr.RootRef r -> ValueOps.normalizeLazy(ctx.root(r.root()), r.span());
      case Expr.Identifier id -> {
        if (!env.containsKey(id.name())) {
          throw new EvalAbortException(
              EvaluationErrorCode.INVALID_INPUT,
              "Unbound identifier '" + id.name() + "'",
              id.span());
        }
        yield ValueOps.normalizeLazy(env.get(id.name()), id.span());
      }
      case Expr.ArrayLiteral a -> evalArray(a, env);
      case Expr.ObjectLiteral o -> evalObject(o, env);
      case Expr.Member ignored -> evalPostfixChain(expr, env);
      case Expr.Index ignored -> evalPostfixChain(expr, env);
      case Expr.Slice ignored -> evalPostfixChain(expr, env);
      case Expr.Call c -> evalCall(c, env);
      case Expr.Lambda l ->
          throw new EvalAbortException(
              EvaluationErrorCode.WRONG_ARGUMENTS,
              "Lambda " + sourceOf(l) + " cannot be evaluated outside a function call",
              l.span());
      case Expr.Unary u -> evalUnary(u, env);
      case Expr.Binary b -> evalBinary(b, env);
      case Expr.Conditional c ->
          ValueOps.isTruthy(eval(c.test(), env))
              ? eval(c.thenBranch(), env)
              : eval(c.elseBranch(), env);
    };
  }

  private List<Object> evalArray(Expr.ArrayLiteral a, Map<String, Object> env) {
    checkArrayLengthAt(a.elements().size(), a.span());
    List<Object> list = new ArrayList<>(a.elements().size());
    for (Expr elem : a.elements()) {
      list.add(eval(elem, env));
    }
    return Collections.unmodifiableList(list);
  }

  private Map<String, Object> evalObject(Expr.ObjectLiteral o, Map<String, Object> env) {
    checkObjectEntriesAt(o.entries().size(), o.span());
    Map<String, Object> map = new LinkedHashMap<>(o.entries().size());
    for (Expr.ObjectLiteral.Entry entry : o.entries()) {
      map.put(entry.key(), eval(entry.value(), env));
    }
    return Collections.unmodifiableMap(map);
  }

  /**
   * Evaluates a postfix chain ({@code .name}, {@code ?.name}, {@code [idx]}, {@code ?.[idx]},
   * {@code [a:b]}, {@code ?.[a:b]}) with JavaScript-style optional-chaining short-circuiting: when
   * a null-safe step encounters {@code null}, the entire remaining chain evaluates to {@code null}.
   */
  private Object evalPostfixChain(Expr outer, Map<String, Object> env) {
    List<Expr> chain = new ArrayList<>();
    Expr cursor = outer;
    while (cursor instanceof Expr.Member
        || cursor instanceof Expr.Index
        || cursor instanceof Expr.Slice) {
      chain.add(cursor);
      cursor =
          switch (cursor) {
            case Expr.Member m -> m.target();
            case Expr.Index i -> i.target();
            case Expr.Slice s -> s.target();
            default -> throw new IllegalStateException();
          };
    }

    Object current = eval(cursor, env);
    // Note: the outermost node was already charged 1 step in eval(); charge the inner chain links.
    for (int i = chain.size() - 1; i >= 0; i--) {
      Expr step = chain.get(i);
      if (i > 0) {
        chargeStepsAt(1, step.span());
      }
      switch (step) {
        case Expr.Member m -> {
          if (current == null) {
            if (m.nullSafe()) {
              return null;
            }
            throw new EvalAbortException(
                EvaluationErrorCode.NULL_VALUE,
                "Cannot read '"
                    + m.name()
                    + "' because "
                    + sourceOf(m.target())
                    + " is null. Use ?. or ??",
                m.span());
          }
          if (!(current instanceof Map<?, ?> map)) {
            throw new EvalAbortException(
                EvaluationErrorCode.TYPE_ERROR,
                "Cannot read '"
                    + m.name()
                    + "' from "
                    + ValueOps.typeName(current)
                    + " ("
                    + sourceOf(m.target())
                    + ")",
                m.span());
          }
          current = ValueOps.normalizeLazy(map.get(m.name()), m.span());
        }
        case Expr.Index idx -> {
          if (current == null) {
            if (idx.nullSafe()) {
              return null;
            }
            throw new EvalAbortException(
                EvaluationErrorCode.NULL_VALUE,
                "Cannot index " + sourceOf(idx.target()) + " because it is null. Use ?.[ ] or ??",
                idx.span());
          }
          Object indexVal = eval(idx.index(), env);
          if (indexVal == null) {
            throw new EvalAbortException(
                EvaluationErrorCode.NULL_VALUE,
                "Index " + sourceOf(idx.index()) + " is null",
                idx.index().span());
          }
          current = applyIndex(current, indexVal, idx);
        }
        case Expr.Slice sl -> {
          if (current == null) {
            if (sl.nullSafe()) {
              return null;
            }
            throw new EvalAbortException(
                EvaluationErrorCode.NULL_VALUE,
                "Cannot slice " + sourceOf(sl.target()) + " because it is null. Use ?.[ ] or ??",
                sl.span());
          }
          Integer from = evalSliceBound(sl.from(), env);
          Integer to = evalSliceBound(sl.to(), env);
          current = applySlice(current, from, to, sl);
        }
        default -> throw new IllegalStateException();
      }
    }
    return current;
  }

  private Object applyIndex(Object target, Object indexVal, Expr.Index idx) {
    if (target instanceof List<?> list) {
      int i = ValueOps.requireIntIndex(indexVal, sourceOf(idx.index()), idx.index().span());
      int resolved = i < 0 ? list.size() + i : i;
      if (resolved < 0 || resolved >= list.size()) {
        return null;
      }
      return ValueOps.normalizeLazy(list.get(resolved), idx.span());
    }
    if (target instanceof Map<?, ?> map) {
      if (!(indexVal instanceof String key)) {
        throw new EvalAbortException(
            EvaluationErrorCode.TYPE_ERROR,
            "Object key "
                + sourceOf(idx.index())
                + " must be a string, got "
                + ValueOps.typeName(indexVal),
            idx.index().span());
      }
      return ValueOps.normalizeLazy(map.get(key), idx.span());
    }
    if (target instanceof String s) {
      int i = ValueOps.requireIntIndex(indexVal, sourceOf(idx.index()), idx.index().span());
      int cpCount = s.codePointCount(0, s.length());
      int resolved = i < 0 ? cpCount + i : i;
      if (resolved < 0 || resolved >= cpCount) {
        return null;
      }
      int utf16Start = s.offsetByCodePoints(0, resolved);
      int cp = s.codePointAt(utf16Start);
      return new String(Character.toChars(cp));
    }
    throw new EvalAbortException(
        EvaluationErrorCode.TYPE_ERROR,
        "Cannot index " + ValueOps.typeName(target) + " (" + sourceOf(idx.target()) + ")",
        idx.span());
  }

  private Integer evalSliceBound(Expr boundExpr, Map<String, Object> env) {
    if (boundExpr == null) {
      return null;
    }
    Object val = eval(boundExpr, env);
    if (val == null) {
      throw new EvalAbortException(
          EvaluationErrorCode.NULL_VALUE,
          "Slice bound " + sourceOf(boundExpr) + " is null",
          boundExpr.span());
    }
    return ValueOps.requireIntIndex(val, sourceOf(boundExpr), boundExpr.span());
  }

  private Object applySlice(Object target, Integer from, Integer to, Expr.Slice sl) {
    if (target instanceof List<?> list) {
      int len = list.size();
      int start = clampSliceBound(from, 0, len);
      int end = clampSliceBound(to, len, len);
      if (end < start) {
        return List.of();
      }
      int sliceLen = end - start;
      checkArrayLengthAt(sliceLen, sl.span());
      List<Object> result = new ArrayList<>(sliceLen);
      for (int i = start; i < end; i++) {
        chargeStepsAt(1, sl.span());
        result.add(ValueOps.normalizeLazy(list.get(i), sl.span()));
      }
      return Collections.unmodifiableList(result);
    }
    if (target instanceof String s) {
      int cpCount = s.codePointCount(0, s.length());
      int start = clampSliceBound(from, 0, cpCount);
      int end = clampSliceBound(to, cpCount, cpCount);
      if (end <= start) {
        return "";
      }
      int utf16Start = s.offsetByCodePoints(0, start);
      int utf16End = s.offsetByCodePoints(utf16Start, end - start);
      checkStringLengthAt(utf16End - utf16Start, sl.span());
      return s.substring(utf16Start, utf16End);
    }
    throw new EvalAbortException(
        EvaluationErrorCode.TYPE_ERROR,
        "Cannot slice " + ValueOps.typeName(target) + " (" + sourceOf(sl.target()) + ")",
        sl.span());
  }

  private static int clampSliceBound(Integer bound, int defaultValue, int len) {
    int v = bound == null ? defaultValue : bound;
    if (v < 0) {
      v = len + v;
    }
    return Math.max(0, Math.min(v, len));
  }

  private Object evalUnary(Expr.Unary u, Map<String, Object> env) {
    Object operand = eval(u.operand(), env);
    if (u.op() == UnaryOp.NOT) {
      return !ValueOps.isTruthy(operand);
    }
    if (operand == null) {
      throw new EvalAbortException(
          EvaluationErrorCode.NULL_VALUE,
          "Cannot negate " + sourceOf(u.operand()) + " because it is null",
          u.span());
    }
    if (!(operand instanceof BigDecimal bd)) {
      throw new EvalAbortException(
          EvaluationErrorCode.TYPE_ERROR,
          "Cannot negate " + ValueOps.typeName(operand) + " (" + sourceOf(u.operand()) + ")",
          u.span());
    }
    return ValueOps.normalizeNumber(bd.negate(), u.span());
  }

  private Object evalBinary(Expr.Binary b, Map<String, Object> env) {
    // Short-circuiting operators first
    if (b.op() == BinaryOp.AND) {
      Object left = eval(b.left(), env);
      if (!ValueOps.isTruthy(left)) {
        return Boolean.FALSE;
      }
      return ValueOps.isTruthy(eval(b.right(), env));
    }
    if (b.op() == BinaryOp.OR) {
      Object left = eval(b.left(), env);
      if (ValueOps.isTruthy(left)) {
        return Boolean.TRUE;
      }
      return ValueOps.isTruthy(eval(b.right(), env));
    }
    if (b.op() == BinaryOp.COALESCE) {
      Object left = eval(b.left(), env);
      return left != null ? left : eval(b.right(), env);
    }

    Object left = eval(b.left(), env);
    Object right = eval(b.right(), env);

    if (b.op() == BinaryOp.EQ) {
      return structuralEquals(left, right, b.span(), 0);
    }
    if (b.op() == BinaryOp.NEQ) {
      return !structuralEquals(left, right, b.span(), 0);
    }

    if (b.op() == BinaryOp.ADD) {
      return evalAdd(left, right, b);
    }

    // All remaining operators (-, *, /, %, <, <=, >, >=) reject null
    if (left == null) {
      throw new EvalAbortException(
          EvaluationErrorCode.NULL_VALUE,
          "Left operand " + sourceOf(b.left()) + " is null for '" + b.op().symbol() + "'",
          b.left().span());
    }
    if (right == null) {
      throw new EvalAbortException(
          EvaluationErrorCode.NULL_VALUE,
          "Right operand " + sourceOf(b.right()) + " is null for '" + b.op().symbol() + "'",
          b.right().span());
    }

    return switch (b.op()) {
      case SUB, MUL, DIV, MOD -> evalArithmetic(left, right, b);
      case LT, LTE, GT, GTE -> evalComparison(left, right, b);
      default -> throw new IllegalStateException("Unexpected op: " + b.op());
    };
  }

  private Object evalAdd(Object left, Object right, Expr.Binary b) {
    if (left instanceof BigDecimal l && right instanceof BigDecimal r) {
      return ValueOps.normalizeNumber(l.add(r, ValueOps.MATH_CONTEXT), b.span());
    }
    if (left instanceof String || right instanceof String) {
      String ls = ValueOps.toConcatString(left, sourceOf(b.left()), b.left().span());
      String rs = ValueOps.toConcatString(right, sourceOf(b.right()), b.right().span());
      checkStringLengthAt(ls.length() + rs.length(), b.span());
      return ls + rs;
    }
    if (left == null) {
      throw new EvalAbortException(
          EvaluationErrorCode.NULL_VALUE,
          "Left operand " + sourceOf(b.left()) + " is null for '+'",
          b.left().span());
    }
    if (right == null) {
      throw new EvalAbortException(
          EvaluationErrorCode.NULL_VALUE,
          "Right operand " + sourceOf(b.right()) + " is null for '+'",
          b.right().span());
    }
    throw new EvalAbortException(
        EvaluationErrorCode.TYPE_ERROR,
        "Cannot apply '+' to "
            + ValueOps.typeName(left)
            + " ("
            + sourceOf(b.left())
            + ") and "
            + ValueOps.typeName(right)
            + " ("
            + sourceOf(b.right())
            + ")",
        b.span());
  }

  private BigDecimal evalArithmetic(Object left, Object right, Expr.Binary b) {
    if (!(left instanceof BigDecimal l)) {
      throw new EvalAbortException(
          EvaluationErrorCode.TYPE_ERROR,
          "Left operand "
              + sourceOf(b.left())
              + " must be a number for '"
              + b.op().symbol()
              + "', got "
              + ValueOps.typeName(left),
          b.left().span());
    }
    if (!(right instanceof BigDecimal r)) {
      throw new EvalAbortException(
          EvaluationErrorCode.TYPE_ERROR,
          "Right operand "
              + sourceOf(b.right())
              + " must be a number for '"
              + b.op().symbol()
              + "', got "
              + ValueOps.typeName(right),
          b.right().span());
    }
    BigDecimal raw =
        switch (b.op()) {
          case SUB -> l.subtract(r, ValueOps.MATH_CONTEXT);
          case MUL -> l.multiply(r, ValueOps.MATH_CONTEXT);
          case DIV -> {
            if (r.compareTo(BigDecimal.ZERO) == 0) {
              throw new EvalAbortException(
                  EvaluationErrorCode.DIVISION_BY_ZERO,
                  "Division by zero (" + sourceOf(b.right()) + ")",
                  b.span());
            }
            yield l.divide(r, ValueOps.MATH_CONTEXT);
          }
          case MOD -> {
            if (r.compareTo(BigDecimal.ZERO) == 0) {
              throw new EvalAbortException(
                  EvaluationErrorCode.DIVISION_BY_ZERO,
                  "Remainder by zero (" + sourceOf(b.right()) + ")",
                  b.span());
            }
            yield l.remainder(r).round(ValueOps.MATH_CONTEXT);
          }
          default -> throw new IllegalStateException();
        };
    return ValueOps.normalizeNumber(raw, b.span());
  }

  private Boolean evalComparison(Object left, Object right, Expr.Binary b) {
    int cmp;
    if (left instanceof BigDecimal l && right instanceof BigDecimal r) {
      cmp = l.compareTo(r);
    } else if (left instanceof String l && right instanceof String r) {
      cmp = ValueOps.compareByCodePoints(l, r);
    } else {
      throw new EvalAbortException(
          EvaluationErrorCode.TYPE_ERROR,
          "Cannot compare "
              + ValueOps.typeName(left)
              + " ("
              + sourceOf(b.left())
              + ") and "
              + ValueOps.typeName(right)
              + " ("
              + sourceOf(b.right())
              + ") with '"
              + b.op().symbol()
              + "'",
          b.span());
    }
    return switch (b.op()) {
      case LT -> cmp < 0;
      case LTE -> cmp <= 0;
      case GT -> cmp > 0;
      case GTE -> cmp >= 0;
      default -> throw new IllegalStateException();
    };
  }

  private boolean structuralEquals(Object rawA, Object rawB, Span span, int depth) {
    if (depth > MAX_EQUALITY_DEPTH) {
      throw new EvalAbortException(
          EvaluationErrorCode.VALUE_TOO_LARGE, "Value nesting is too deep to compare", span);
    }
    Object a = ValueOps.normalizeLazy(rawA, span);
    Object b = ValueOps.normalizeLazy(rawB, span);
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
        chargeStepsAt(1, span);
        if (!structuralEquals(la.get(i), lb.get(i), span, depth + 1)) {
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
        chargeStepsAt(1, span);
        if (!(entry.getKey() instanceof String key)) {
          throw new EvalAbortException(
              EvaluationErrorCode.INVALID_INPUT, "Object keys must be strings", span);
        }
        if (!mb.containsKey(key)) {
          return false;
        }
        if (!structuralEquals(entry.getValue(), mb.get(key), span, depth + 1)) {
          return false;
        }
      }
      return true;
    }
    return false;
  }

  private Object evalCall(Expr.Call call, Map<String, Object> env) {
    ExpressionFunction fn =
        ctx.functions()
            .find(call.name())
            .orElseThrow(() ->
                new EvalAbortException(
                    EvaluationErrorCode.UNKNOWN_FUNCTION,
                    "Unknown function '" + call.name() + "'",
                    call.span()));

    int argCount = call.args().size();
    if (argCount < fn.minArgs() || argCount > fn.maxArgs()) {
      throw new EvalAbortException(
          EvaluationErrorCode.WRONG_ARGUMENTS,
          "Function '"
              + call.name()
              + "' expects "
              + (fn.minArgs() == fn.maxArgs() ? fn.minArgs() : fn.minArgs() + ".." + fn.maxArgs())
              + " argument(s), got "
              + argCount,
          call.span());
    }

    List<Object> evaluatedArgs = new ArrayList<>(argCount);
    for (int i = 0; i < argCount; i++) {
      Expr argExpr = call.args().get(i);
      boolean expectsLambda = fn.isLambdaArg(i);
      if (argExpr instanceof Expr.Lambda lambda) {
        if (!expectsLambda) {
          throw new EvalAbortException(
              EvaluationErrorCode.WRONG_ARGUMENTS,
              "Function '" + call.name() + "' does not accept a lambda for argument " + (i + 1),
              lambda.span());
        }
        evaluatedArgs.add(createLambdaValue(lambda, env));
      } else {
        if (expectsLambda) {
          throw new EvalAbortException(
              EvaluationErrorCode.WRONG_ARGUMENTS,
              "Function '"
                  + call.name()
                  + "' expects a lambda for argument "
                  + (i + 1)
                  + " ("
                  + sourceOf(argExpr)
                  + ")",
              argExpr.span());
        }
        evaluatedArgs.add(eval(argExpr, env));
      }
    }

    CallContext callContext = new FunctionCallContext(call.span());
    Object rawResult;
    try {
      rawResult = fn.call(Collections.unmodifiableList(evaluatedArgs), callContext);
    } catch (EvalAbortException e) {
      throw e;
    } catch (FunctionException e) {
      throw new EvalAbortException(
          EvaluationErrorCode.FUNCTION_ERROR,
          "Function '" + call.name() + "' failed: " + ValueOps.truncate(e.getMessage()),
          call.span());
    } catch (RuntimeException e) {
      throw new EvalAbortException(
          EvaluationErrorCode.FUNCTION_ERROR,
          "Function '" + call.name() + "' failed unexpectedly",
          call.span());
    }

    Object normalized = ValueOps.normalizeLazy(rawResult, call.span());
    if (normalized instanceof String s) {
      checkStringLengthAt(s.length(), call.span());
    } else if (normalized instanceof List<?> list) {
      checkArrayLengthAt(list.size(), call.span());
    } else if (normalized instanceof Map<?, ?> map) {
      checkObjectEntriesAt(map.size(), call.span());
    }
    return normalized;
  }

  private LambdaValue createLambdaValue(Expr.Lambda lambda, Map<String, Object> capturedEnv) {
    return params -> {
      chargeStepsAt(1, lambda.span());
      Map<String, Object> childEnv = new HashMap<>(capturedEnv);
      List<String> paramNames = lambda.params();
      for (int i = 0; i < paramNames.size(); i++) {
        Object val = (params != null && i < params.length) ? params[i] : null;
        childEnv.put(paramNames.get(i), ValueOps.normalizeLazy(val, lambda.span()));
      }
      return eval(lambda.body(), childEnv);
    };
  }

  private final class FunctionCallContext implements CallContext {

    private final Span callSpan;

    private FunctionCallContext(Span callSpan) {
      this.callSpan = callSpan;
    }

    @Override
    public void chargeSteps(int steps) {
      chargeStepsAt(steps, callSpan);
    }

    @Override
    public void checkStringLength(int length) {
      checkStringLengthAt(length, callSpan);
    }

    @Override
    public void checkArrayLength(int length) {
      checkArrayLengthAt(length, callSpan);
    }

    @Override
    public void checkObjectEntries(int size) {
      checkObjectEntriesAt(size, callSpan);
    }

    @Override
    public EvaluationLimits limits() {
      return limits;
    }

    @Override
    public Clock clock() {
      return ctx.clock();
    }
  }
}
