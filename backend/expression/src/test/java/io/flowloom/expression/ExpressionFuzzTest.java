package io.flowloom.expression;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Random;
import org.junit.jupiter.api.Test;

class ExpressionFuzzTest {

  private static final long[] SEEDS = {1L, 42L, 1337L, 20261218L};
  private static final int RANDOM_PER_SEED = 5_000;
  private static final int MUTATIONS_PER_SEED = 5_000;
  private static final long MAX_NANOS_PER_INPUT = 50_000_000L; // 50 ms

  private static final char[] ALPHABET =
      ("abcxyz0123456789_$.,:;?!+-*/%&|=<>()[]{}\"'\\ \t\n").toCharArray();

  private static final List<String> VALID_SEEDS =
      List.of(
          "1 + 2 * 3",
          "$json.a ? 0.5 : 1",
          "$node.Lead.json.items[0]?.name ?? 'unknown'",
          "map($json.items, (x, i) => x.price * i > 10)",
          "Hi {{ $json.name }}! Score: {{ round($json.score * 100) }}%",
          "{{ '}}' }} and \\{{ literal }}",
          "$json.arr?.[1:3]",
          "{name: \"a\\nb\", flag: !false}",
          "{{ {a: {b: 1}} }}",
          "1e999999999 + 1e-999999999");

  @Test
  void fuzzRandomStringsAndMutationsNeverThrowAndStayFastWithValidSpans() {
    // Warm up ANTLR ATN/DFA class loading so random#0 does not measure one-time JVM init.
    ExpressionParser.parse("1 + 1");
    TemplateParser.parse("{{ 1 + 1 }}");

    for (long seed : SEEDS) {
      Random rng = new Random(seed);

      // 5,000 random strings per seed (20,000 total)
      for (int i = 0; i < RANDOM_PER_SEED; i++) {
        int len = rng.nextInt(80);
        StringBuilder sb = new StringBuilder(len);
        for (int j = 0; j < len; j++) {
          sb.append(ALPHABET[rng.nextInt(ALPHABET.length)]);
        }
        String input = sb.toString();
        verifyNeverThrowsAndFast(seed, "random#" + i, input);
      }

      // 5,000 random mutations of valid samples per seed (20,000 total)
      for (int i = 0; i < MUTATIONS_PER_SEED; i++) {
        String base = VALID_SEEDS.get(rng.nextInt(VALID_SEEDS.size()));
        String mutated = mutate(base, rng);
        verifyNeverThrowsAndFast(seed, "mutation#" + i, mutated);
      }

      // Long-exponent stress cases per seed
      for (int i = 0; i < 200; i++) {
        String sign = rng.nextBoolean() ? "" : "-";
        int expDigits = 4 + rng.nextInt(30);
        StringBuilder num = new StringBuilder();
        num.append(rng.nextInt(10)).append('e').append(sign);
        for (int d = 0; d < expDigits; d++) {
          num.append(rng.nextInt(10));
        }
        verifyNeverThrowsAndFast(seed, "longexp#" + i, num.toString());
      }
    }
  }

  private static String mutate(String base, Random rng) {
    StringBuilder sb = new StringBuilder(base);
    int ops = 1 + rng.nextInt(4);
    for (int k = 0; k < ops; k++) {
      int action = rng.nextInt(3);
      if (action == 0 || sb.isEmpty()) {
        // insert
        int pos = rng.nextInt(sb.length() + 1);
        sb.insert(pos, ALPHABET[rng.nextInt(ALPHABET.length)]);
      } else if (action == 1) {
        // delete
        int pos = rng.nextInt(sb.length());
        sb.deleteCharAt(pos);
      } else {
        // swap or replace
        int pos = rng.nextInt(sb.length());
        sb.setCharAt(pos, ALPHABET[rng.nextInt(ALPHABET.length)]);
      }
    }
    return sb.toString();
  }

  private static void verifyNeverThrowsAndFast(long seed, String label, String input) {
    long t0 = System.nanoTime();
    ParseResult<Expr> exprRes = ExpressionParser.parse(input);
    long dExpr = System.nanoTime() - t0;
    assertTrue(
        dExpr <= MAX_NANOS_PER_INPUT,
        () ->
            "ExpressionParser exceeded 50ms ("
                + (dExpr / 1_000_000L)
                + "ms) for seed="
                + seed
                + " "
                + label
                + " input="
                + input);
    assertValidSpans(seed, label, input, exprRes);

    long t1 = System.nanoTime();
    ParseResult<Template> tplRes = TemplateParser.parse(input);
    long dTpl = System.nanoTime() - t1;
    assertTrue(
        dTpl <= MAX_NANOS_PER_INPUT,
        () ->
            "TemplateParser exceeded 50ms ("
                + (dTpl / 1_000_000L)
                + "ms) for seed="
                + seed
                + " "
                + label
                + " input="
                + input);
    assertValidSpans(seed, label, input, tplRes);
  }

  private static void assertValidSpans(
      long seed, String label, String input, ParseResult<?> result) {
    if (result.isOk()) {
      return;
    }
    assertTrue(
        result.errors().size() <= ParseResult.MAX_ERRORS,
        () -> "Too many errors for seed=" + seed + " " + label);
    for (ExpressionError err : result.errors()) {
      Span s = err.span();
      assertTrue(
          s.start() >= 0 && s.start() <= s.end() && s.end() <= input.length(),
          () ->
              "Out-of-bounds span "
                  + s
                  + " for length "
                  + input.length()
                  + " seed="
                  + seed
                  + " "
                  + label
                  + " input="
                  + input);
    }
  }
}
