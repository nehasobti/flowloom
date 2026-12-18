package io.flowloom.expression.functions;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.expression.EvalResult;
import io.flowloom.expression.EvaluationContext;
import io.flowloom.expression.Evaluator;
import io.flowloom.expression.Expr;
import io.flowloom.expression.ExpressionParser;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import org.junit.jupiter.api.Test;

class StandardFunctionsPropertyTest {

  private static final long[] SEEDS = {1L, 42L, 1337L, 20261218L};

  private static EvalResult eval(String expr, Map<String, Object> json) {
    Expr ast = ExpressionParser.parse(expr).value();
    EvaluationContext ctx =
        EvaluationContext.builder().json(json).functions(StandardFunctions.registry()).build();
    return Evaluator.evaluate(ast, expr, ctx);
  }

  @Test
  void arrayReverseUniqueSortAndSortByProperties() {
    for (long seed : SEEDS) {
      Random rng = new Random(seed);
      for (int i = 0; i < 100; i++) {
        int len = rng.nextInt(15);
        List<Object> arr = new ArrayList<>(len);
        List<Object> keyed = new ArrayList<>(len);
        for (int j = 0; j < len; j++) {
          int v = rng.nextInt(-5, 6);
          arr.add(BigDecimal.valueOf(v));
          keyed.add(Map.of("k", BigDecimal.valueOf(v), "idx", BigDecimal.valueOf(j)));
        }

        // reverse(reverse(a)) == a
        EvalResult rev = eval("reverse(reverse($json.a))", Map.of("a", arr));
        assertTrue(rev.isOk(), () -> "seed=" + seed + " err=" + rev.error());
        assertEquals(arr, rev.value(), () -> "reverse involution failed seed=" + seed);

        // unique(unique(a)) == unique(a)
        Object u1 = eval("unique($json.a)", Map.of("a", arr)).value();
        Object u2 = eval("unique($json.a)", Map.of("a", u1)).value();
        assertEquals(u1, u2, () -> "unique idempotence failed seed=" + seed);

        // sort is idempotent
        Object s1 = eval("sort($json.a)", Map.of("a", arr)).value();
        Object s2 = eval("sort($json.a)", Map.of("a", s1)).value();
        assertEquals(s1, s2, () -> "sort idempotence failed seed=" + seed);

        // sortBy is stable (items with equal 'k' keep ascending original 'idx')
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> sorted =
            (List<Map<String, Object>>)
                eval("sortBy($json.items, x => x.k)", Map.of("items", keyed)).value();
        for (int j = 1; j < sorted.size(); j++) {
          BigDecimal prevK = (BigDecimal) sorted.get(j - 1).get("k");
          BigDecimal currK = (BigDecimal) sorted.get(j).get("k");
          assertTrue(prevK.compareTo(currK) <= 0, () -> "Not sorted seed=" + seed);
          if (prevK.compareTo(currK) == 0) {
            BigDecimal prevIdx = (BigDecimal) sorted.get(j - 1).get("idx");
            BigDecimal currIdx = (BigDecimal) sorted.get(j).get("idx");
            assertTrue(prevIdx.compareTo(currIdx) < 0, () -> "sortBy not stable seed=" + seed);
          }
        }
      }
    }
  }

  @Test
  void encodingAndJsonRoundTripProperties() {
    for (long seed : SEEDS) {
      Random rng = new Random(seed);
      for (int i = 0; i < 100; i++) {
        String s = randomTextWithEmojiAndControls(rng);

        // base64Decode(base64Encode(s)) == s
        EvalResult b64 = eval("base64Decode(base64Encode($json.s))", Map.of("s", s));
        assertTrue(b64.isOk(), () -> "base64 failed seed=" + seed + " err=" + b64.error());
        assertEquals(s, b64.value(), () -> "base64 roundtrip failed seed=" + seed);

        // urlDecode(urlEncode(s)) == s
        EvalResult url = eval("urlDecode(urlEncode($json.s))", Map.of("s", s));
        assertTrue(url.isOk(), () -> "url failed seed=" + seed + " err=" + url.error());
        assertEquals(s, url.value(), () -> "url roundtrip failed seed=" + seed);

        // parseJson(toJson(v)) == v
        Object val = randomValue(rng, 0);
        Map<String, Object> wrap = new LinkedHashMap<>();
        wrap.put("v", val);
        EvalResult jsonRt = eval("parseJson(toJson($json.v))", wrap);
        assertTrue(jsonRt.isOk(), () -> "json failed seed=" + seed + " err=" + jsonRt.error());
        assertEquals(val, jsonRt.value(), () -> "json roundtrip failed seed=" + seed);
      }
    }
  }

  private static String randomTextWithEmojiAndControls(Random rng) {
    int len = rng.nextInt(25);
    StringBuilder sb = new StringBuilder();
    for (int i = 0; i < len; i++) {
      switch (rng.nextInt(6)) {
        case 0 -> sb.append((char) ('a' + rng.nextInt(26)));
        case 1 -> sb.append((char) rng.nextInt(0x20)); // control chars incl \n \t \r \u0000
        case 2 -> sb.append("\"\\/&?+=% ".charAt(rng.nextInt(9)));
        case 3 -> sb.append("\uD83D\uDE00"); // emoji
        case 4 -> sb.append("\u00E9"); // accented char
        default -> sb.append((char) ('0' + rng.nextInt(10)));
      }
    }
    return sb.toString();
  }

  private static Object randomValue(Random rng, int depth) {
    if (depth >= 3) {
      return switch (rng.nextInt(4)) {
        case 0 -> null;
        case 1 -> rng.nextBoolean();
        case 2 ->
            BigDecimal.valueOf(rng.nextInt(-1000, 1001), rng.nextInt(3))
                        .stripTrailingZeros()
                        .scale()
                    < 0
                ? BigDecimal.valueOf(rng.nextInt(-1000, 1001))
                : new BigDecimal(rng.nextInt(-1000, 1001) + ".25");
        default -> randomTextWithEmojiAndControls(rng);
      };
    }
    return switch (rng.nextInt(6)) {
      case 0 -> null;
      case 1 -> rng.nextBoolean();
      case 2 -> BigDecimal.valueOf(rng.nextInt(-500, 501));
      case 3 -> randomTextWithEmojiAndControls(rng);
      case 4 -> {
        int n = rng.nextInt(4);
        List<Object> list = new ArrayList<>(n);
        for (int i = 0; i < n; i++) {
          list.add(randomValue(rng, depth + 1));
        }
        yield list;
      }
      default -> {
        int n = rng.nextInt(4);
        Map<String, Object> map = new LinkedHashMap<>();
        for (int i = 0; i < n; i++) {
          map.put("k" + i, randomValue(rng, depth + 1));
        }
        yield map;
      }
    };
  }
}
