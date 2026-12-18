package io.flowloom.expression;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.math.MathContext;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import org.junit.jupiter.api.Test;

class EvaluatorPropertyTest {

  private static final long[] SEEDS = {7L, 42L, 1337L, 9001L, 20261218L};
  private static final int CASES_PER_SEED = 1_000; // 5,000 total
  private static final Span DUMMY_SPAN = new Span(0, 1, 1, 1);

  @Test
  void randomWellFormedAstsNeverThrowAndAreDeterministic() {
    for (long seed : SEEDS) {
      Random rng = new Random(seed);
      for (int i = 0; i < CASES_PER_SEED; i++) {
        Map<String, Object> data = randomJsonObject(rng, 0);
        EvaluationContext ctx = EvaluationContext.builder().json(data).build();
        Expr ast = randomExpr(rng, 0);

        EvalResult first = Evaluator.evaluate(ast, ctx);
        EvalResult second = Evaluator.evaluate(ast, ctx);

        int caseNum = i;
        assertEquals(
            first.isOk(),
            second.isOk(),
            () -> "Non-deterministic ok flag for seed=" + seed + " case=" + caseNum);
        if (first.isOk()) {
          assertEquals(
              first.value(),
              second.value(),
              () -> "Non-deterministic value for seed=" + seed + " case=" + caseNum);
        } else {
          assertEquals(
              first.error().code(),
              second.error().code(),
              () -> "Non-deterministic error for seed=" + seed + " case=" + caseNum);
        }
      }
    }
  }

  @Test
  void numberAlgebraPropertiesHoldWithinDecimal128() {
    Random rng = new Random(20261218L);
    for (int i = 0; i < 1_000; i++) {
      BigDecimal a = BigDecimal.valueOf(rng.nextInt(-10_000, 10_001), rng.nextInt(4));
      BigDecimal b = BigDecimal.valueOf(rng.nextInt(1, 10_001), rng.nextInt(4));
      if (rng.nextBoolean()) {
        b = b.negate();
      }
      EvaluationContext ctx = EvaluationContext.builder().json(Map.of("a", a, "b", b)).build();

      // Commutativity: a + b == b + a
      Expr ab = ExpressionParser.parse("$json.a + $json.b").value();
      Expr ba = ExpressionParser.parse("$json.b + $json.a").value();
      assertEquals(
          Evaluator.evaluate(ab, ctx).value(),
          Evaluator.evaluate(ba, ctx).value(),
          "Commutativity failed for a=" + a + " b=" + b);

      // Inverse: (a * b) / b == a within DECIMAL128
      Expr roundTrip = ExpressionParser.parse("($json.a * $json.b) / $json.b").value();
      BigDecimal actual = (BigDecimal) Evaluator.evaluate(roundTrip, ctx).value();
      BigDecimal expected = a.multiply(b, MathContext.DECIMAL128).divide(b, MathContext.DECIMAL128);
      assertTrue(
          actual.compareTo(expected) == 0,
          "Expected " + expected + " but got " + actual + " for a=" + a + " b=" + b);
    }
  }

  private static Expr randomExpr(Random rng, int depth) {
    if (depth >= 4) {
      return randomLeaf(rng);
    }
    return switch (rng.nextInt(10)) {
      case 0, 1 -> randomLeaf(rng);
      case 2 -> {
        BinaryOp[] ops = BinaryOp.values();
        yield new Expr.Binary(
            ops[rng.nextInt(ops.length)],
            randomExpr(rng, depth + 1),
            randomExpr(rng, depth + 1),
            DUMMY_SPAN);
      }
      case 3 -> {
        UnaryOp op = rng.nextBoolean() ? UnaryOp.NOT : UnaryOp.NEGATE;
        yield new Expr.Unary(op, randomExpr(rng, depth + 1), DUMMY_SPAN);
      }
      case 4 ->
          new Expr.Conditional(
              randomExpr(rng, depth + 1),
              randomExpr(rng, depth + 1),
              randomExpr(rng, depth + 1),
              DUMMY_SPAN);
      case 5 ->
          new Expr.Member(
              randomExpr(rng, depth + 1), randomKey(rng), rng.nextBoolean(), DUMMY_SPAN);
      case 6 ->
          new Expr.Index(
              randomExpr(rng, depth + 1),
              randomExpr(rng, depth + 1),
              rng.nextBoolean(),
              DUMMY_SPAN);
      case 7 ->
          new Expr.Slice(
              randomExpr(rng, depth + 1),
              rng.nextBoolean() ? null : randomExpr(rng, depth + 1),
              rng.nextBoolean() ? null : randomExpr(rng, depth + 1),
              rng.nextBoolean(),
              DUMMY_SPAN);
      case 8 -> {
        int len = rng.nextInt(3);
        List<Expr> elems = new ArrayList<>(len);
        for (int i = 0; i < len; i++) {
          elems.add(randomExpr(rng, depth + 1));
        }
        yield new Expr.ArrayLiteral(elems, DUMMY_SPAN);
      }
      default -> {
        int len = rng.nextInt(3);
        List<Expr.ObjectLiteral.Entry> entries = new ArrayList<>(len);
        for (int i = 0; i < len; i++) {
          entries.add(
              new Expr.ObjectLiteral.Entry(randomKey(rng), randomExpr(rng, depth + 1), DUMMY_SPAN));
        }
        yield new Expr.ObjectLiteral(entries, DUMMY_SPAN);
      }
    };
  }

  private static Expr randomLeaf(Random rng) {
    return switch (rng.nextInt(6)) {
      case 0 -> new Expr.NumberLiteral(BigDecimal.valueOf(rng.nextInt(-5, 6)), DUMMY_SPAN);
      case 1 -> new Expr.StringLiteral(rng.nextBoolean() ? "abc" : "", DUMMY_SPAN);
      case 2 -> new Expr.BooleanLiteral(rng.nextBoolean(), DUMMY_SPAN);
      case 3 -> new Expr.NullLiteral(DUMMY_SPAN);
      case 4 -> new Expr.RootRef(Root.JSON, DUMMY_SPAN);
      default ->
          new Expr.Member(
              new Expr.RootRef(Root.JSON, DUMMY_SPAN), randomKey(rng), false, DUMMY_SPAN);
    };
  }

  private static Map<String, Object> randomJsonObject(Random rng, int depth) {
    Map<String, Object> map = new LinkedHashMap<>();
    int size = rng.nextInt(4);
    for (int i = 0; i < size; i++) {
      map.put(randomKey(rng), randomJsonValue(rng, depth + 1));
    }
    return map;
  }

  private static Object randomJsonValue(Random rng, int depth) {
    if (depth >= 2) {
      return switch (rng.nextInt(4)) {
        case 0 -> rng.nextInt(-3, 4);
        case 1 -> rng.nextBoolean() ? "hi" : "";
        case 2 -> rng.nextBoolean();
        default -> null;
      };
    }
    return switch (rng.nextInt(6)) {
      case 0 -> rng.nextInt(-3, 4);
      case 1 -> rng.nextBoolean() ? "hello" : "";
      case 2 -> rng.nextBoolean();
      case 3 -> null;
      case 4 -> List.of(1, 2, "x");
      default -> randomJsonObject(rng, depth + 1);
    };
  }

  private static String randomKey(Random rng) {
    return switch (rng.nextInt(3)) {
      case 0 -> "a";
      case 1 -> "b";
      default -> "c";
    };
  }
}
