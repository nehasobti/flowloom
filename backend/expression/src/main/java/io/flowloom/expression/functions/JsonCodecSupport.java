package io.flowloom.expression.functions;

import io.flowloom.expression.CallContext;
import io.flowloom.expression.FunctionException;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Pure-Java JSON parser and serializer for {@code parseJson} and {@code toJson}. */
final class JsonCodecSupport {

  static final int MAX_DEPTH = 64;
  private static final int MAX_SIGNIFICANT_DIGITS = 34;
  private static final long MAX_EXPONENT = 308L;
  private static final long MIN_EXPONENT = -308L;

  private JsonCodecSupport() {}

  static String write(Object value, boolean pretty, CallContext ctx) {
    StringBuilder sb = new StringBuilder();
    appendValue(sb, value, pretty, 0, ctx);
    return sb.toString();
  }

  private static void appendValue(
      StringBuilder sb, Object raw, boolean pretty, int depth, CallContext ctx) {
    if (depth > MAX_DEPTH) {
      throw new FunctionException("JSON nesting exceeds maximum depth of " + MAX_DEPTH);
    }
    ctx.chargeSteps(1);
    Object v = FnSupport.normalize(raw);
    if (v == null) {
      append(sb, "null", ctx);
    } else if (v instanceof Boolean b) {
      append(sb, Boolean.toString(b), ctx);
    } else if (v instanceof BigDecimal bd) {
      append(sb, bd.toPlainString(), ctx);
    } else if (v instanceof String s) {
      appendJsonString(sb, s, ctx);
    } else if (v instanceof List<?> list) {
      if (list.isEmpty()) {
        append(sb, "[]", ctx);
        return;
      }
      append(sb, "[", ctx);
      for (int i = 0; i < list.size(); i++) {
        if (i > 0) {
          append(sb, ",", ctx);
        }
        if (pretty) {
          appendIndent(sb, depth + 1, ctx);
        }
        appendValue(sb, list.get(i), pretty, depth + 1, ctx);
      }
      if (pretty) {
        appendIndent(sb, depth, ctx);
      }
      append(sb, "]", ctx);
    } else if (v instanceof Map<?, ?> map) {
      if (map.isEmpty()) {
        append(sb, "{}", ctx);
        return;
      }
      append(sb, "{", ctx);
      boolean first = true;
      for (Map.Entry<?, ?> e : map.entrySet()) {
        if (!(e.getKey() instanceof String key)) {
          throw new FunctionException("Object keys must be strings");
        }
        if (!first) {
          append(sb, ",", ctx);
        }
        first = false;
        if (pretty) {
          appendIndent(sb, depth + 1, ctx);
        }
        appendJsonString(sb, key, ctx);
        append(sb, pretty ? ": " : ":", ctx);
        appendValue(sb, e.getValue(), pretty, depth + 1, ctx);
      }
      if (pretty) {
        appendIndent(sb, depth, ctx);
      }
      append(sb, "}", ctx);
    }
  }

  private static void appendIndent(StringBuilder sb, int depth, CallContext ctx) {
    int needed = 1 + depth * 2;
    ctx.checkStringLength(sb.length() + needed);
    sb.append('\n');
    for (int i = 0; i < depth; i++) {
      sb.append("  ");
    }
  }

  private static void appendJsonString(StringBuilder sb, String s, CallContext ctx) {
    append(sb, "\"", ctx);
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      String esc =
          switch (c) {
            case '"' -> "\\\"";
            case '\\' -> "\\\\";
            case '\b' -> "\\b";
            case '\f' -> "\\f";
            case '\n' -> "\\n";
            case '\r' -> "\\r";
            case '\t' -> "\\t";
            default -> c < 0x20 ? String.format("\\u%04x", (int) c) : null;
          };
      if (esc != null) {
        append(sb, esc, ctx);
      } else {
        ctx.checkStringLength(sb.length() + 1);
        sb.append(c);
      }
    }
    append(sb, "\"", ctx);
  }

  private static void append(StringBuilder sb, String text, CallContext ctx) {
    ctx.checkStringLength(sb.length() + text.length());
    sb.append(text);
  }

  static Object parse(String text, CallContext ctx) {
    FnSupport.chargeChars(ctx, text.length());
    Parser parser = new Parser(text, ctx);
    Object value = parser.parseValue(0);
    parser.skipWhitespace();
    if (parser.pos < parser.len) {
      throw new FunctionException(
          "Unexpected trailing character '"
              + parser.text.charAt(parser.pos)
              + "' at position "
              + parser.pos);
    }
    return value;
  }

  private static final class Parser {
    private final String text;
    private final int len;
    private final CallContext ctx;
    private int pos = 0;

    private Parser(String text, CallContext ctx) {
      this.text = text;
      this.len = text.length();
      this.ctx = ctx;
    }

    private void skipWhitespace() {
      while (pos < len) {
        char c = text.charAt(pos);
        if (c == ' ' || c == '\t' || c == '\r' || c == '\n') {
          pos++;
        } else {
          break;
        }
      }
    }

    private Object parseValue(int depth) {
      if (depth > MAX_DEPTH) {
        throw new FunctionException(
            "JSON nesting exceeds maximum depth of " + MAX_DEPTH + " at position " + pos);
      }
      ctx.chargeSteps(1);
      skipWhitespace();
      if (pos >= len) {
        throw new FunctionException("Unexpected end of JSON at position " + pos);
      }
      char c = text.charAt(pos);
      return switch (c) {
        case '{' -> parseObject(depth);
        case '[' -> parseArray(depth);
        case '"' -> parseString();
        case 't' -> parseLiteral("true", Boolean.TRUE);
        case 'f' -> parseLiteral("false", Boolean.FALSE);
        case 'n' -> parseLiteral("null", null);
        default -> {
          if (c == '-' || (c >= '0' && c <= '9')) {
            yield parseNumber();
          }
          throw new FunctionException("Unexpected character '" + c + "' at position " + pos);
        }
      };
    }

    private Object parseLiteral(String literal, Object value) {
      if (text.startsWith(literal, pos)) {
        pos += literal.length();
        return value;
      }
      throw new FunctionException("Invalid token at position " + pos);
    }

    private Map<String, Object> parseObject(int depth) {
      if (depth + 1 > MAX_DEPTH) {
        throw new FunctionException(
            "JSON nesting exceeds maximum depth of " + MAX_DEPTH + " at position " + pos);
      }
      pos++; // '{'
      skipWhitespace();
      if (pos < len && text.charAt(pos) == '}') {
        pos++;
        return Map.of();
      }
      Map<String, Object> map = new LinkedHashMap<>();
      while (true) {
        skipWhitespace();
        if (pos >= len || text.charAt(pos) != '"') {
          throw new FunctionException("Expected string key at position " + pos);
        }
        int keyPos = pos;
        String key = parseString();
        if (map.containsKey(key)) {
          throw new FunctionException("Duplicate key '" + key + "' at position " + keyPos);
        }
        skipWhitespace();
        if (pos >= len || text.charAt(pos) != ':') {
          throw new FunctionException("Expected ':' at position " + pos);
        }
        pos++;
        ctx.checkObjectEntries(map.size() + 1);
        Object val = parseValue(depth + 1);
        map.put(key, val);
        skipWhitespace();
        if (pos >= len) {
          throw new FunctionException("Unterminated object at position " + pos);
        }
        char sep = text.charAt(pos);
        if (sep == '}') {
          pos++;
          return Collections.unmodifiableMap(map);
        }
        if (sep != ',') {
          throw new FunctionException("Expected ',' or '}' at position " + pos);
        }
        pos++;
      }
    }

    private List<Object> parseArray(int depth) {
      if (depth + 1 > MAX_DEPTH) {
        throw new FunctionException(
            "JSON nesting exceeds maximum depth of " + MAX_DEPTH + " at position " + pos);
      }
      pos++; // '['
      skipWhitespace();
      if (pos < len && text.charAt(pos) == ']') {
        pos++;
        return List.of();
      }
      List<Object> list = new ArrayList<>();
      while (true) {
        ctx.checkArrayLength(list.size() + 1);
        list.add(parseValue(depth + 1));
        skipWhitespace();
        if (pos >= len) {
          throw new FunctionException("Unterminated array at position " + pos);
        }
        char sep = text.charAt(pos);
        if (sep == ']') {
          pos++;
          return Collections.unmodifiableList(list);
        }
        if (sep != ',') {
          throw new FunctionException("Expected ',' or ']' at position " + pos);
        }
        pos++;
      }
    }

    private String parseString() {
      int startPos = pos;
      pos++; // '"'
      StringBuilder sb = new StringBuilder();
      while (pos < len) {
        char c = text.charAt(pos++);
        if (c == '"') {
          return sb.toString();
        }
        if (c < 0x20) {
          throw new FunctionException(
              "Unescaped control character in string at position " + (pos - 1));
        }
        if (c == '\\') {
          if (pos >= len) {
            throw new FunctionException("Unterminated escape in string at position " + (pos - 1));
          }
          char esc = text.charAt(pos++);
          switch (esc) {
            case '"', '\\', '/' -> appendChar(sb, esc);
            case 'b' -> appendChar(sb, '\b');
            case 'f' -> appendChar(sb, '\f');
            case 'n' -> appendChar(sb, '\n');
            case 'r' -> appendChar(sb, '\r');
            case 't' -> appendChar(sb, '\t');
            case 'u' -> {
              int escPos = pos - 2;
              char ch = readHex4(escPos);
              if (Character.isLowSurrogate(ch)) {
                throw new FunctionException("Invalid unicode escape at position " + escPos);
              }
              if (Character.isHighSurrogate(ch)) {
                if (pos + 2 > len || text.charAt(pos) != '\\' || text.charAt(pos + 1) != 'u') {
                  throw new FunctionException("Invalid unicode escape at position " + escPos);
                }
                pos += 2;
                char low = readHex4(escPos);
                if (!Character.isLowSurrogate(low)) {
                  throw new FunctionException("Invalid unicode escape at position " + escPos);
                }
                appendChar(sb, ch);
                appendChar(sb, low);
              } else {
                appendChar(sb, ch);
              }
            }
            default ->
                throw new FunctionException(
                    "Invalid escape '\\" + esc + "' at position " + (pos - 2));
          }
        } else {
          appendChar(sb, c);
        }
      }
      throw new FunctionException("Unterminated string starting at position " + startPos);
    }

    private char readHex4(int escPos) {
      if (pos + 4 > len) {
        throw new FunctionException("Invalid unicode escape at position " + escPos);
      }
      int code = 0;
      for (int i = 0; i < 4; i++) {
        int digit = Character.digit(text.charAt(pos + i), 16);
        if (digit < 0) {
          throw new FunctionException("Invalid unicode escape at position " + escPos);
        }
        code = (code << 4) | digit;
      }
      pos += 4;
      return (char) code;
    }

    private void appendChar(StringBuilder sb, char c) {
      ctx.checkStringLength(sb.length() + 1);
      sb.append(c);
    }

    private BigDecimal parseNumber() {
      int start = pos;
      if (text.charAt(pos) == '-') {
        pos++;
      }
      int intStart = pos;
      if (pos >= len) {
        throw new FunctionException("Invalid number at position " + start);
      }
      if (text.charAt(pos) == '0') {
        pos++;
      } else if (text.charAt(pos) >= '1' && text.charAt(pos) <= '9') {
        while (pos < len && text.charAt(pos) >= '0' && text.charAt(pos) <= '9') {
          pos++;
        }
      } else {
        throw new FunctionException("Invalid number at position " + start);
      }
      int intEnd = pos;

      int fracStart = pos;
      int fracEnd = pos;
      if (pos < len && text.charAt(pos) == '.') {
        pos++;
        fracStart = pos;
        if (pos >= len || text.charAt(pos) < '0' || text.charAt(pos) > '9') {
          throw new FunctionException("Invalid number at position " + start);
        }
        while (pos < len && text.charAt(pos) >= '0' && text.charAt(pos) <= '9') {
          pos++;
        }
        fracEnd = pos;
      }

      String expPart = null;
      if (pos < len && (text.charAt(pos) == 'e' || text.charAt(pos) == 'E')) {
        pos++;
        int expStart = pos;
        if (pos < len && (text.charAt(pos) == '+' || text.charAt(pos) == '-')) {
          pos++;
        }
        if (pos >= len || text.charAt(pos) < '0' || text.charAt(pos) > '9') {
          throw new FunctionException("Invalid exponent at position " + start);
        }
        while (pos < len && text.charAt(pos) >= '0' && text.charAt(pos) <= '9') {
          pos++;
        }
        expPart = text.substring(expStart, pos);
      }

      String intPart = text.substring(intStart, intEnd);
      String fracPart = text.substring(fracStart, fracEnd);
      String allDigits = intPart + fracPart;
      int firstNonZero = -1;
      for (int i = 0; i < allDigits.length(); i++) {
        if (allDigits.charAt(i) != '0') {
          firstNonZero = i;
          break;
        }
      }
      if (firstNonZero < 0) {
        return BigDecimal.ZERO;
      }
      int sigDigits = allDigits.length() - firstNonZero;
      if (sigDigits > MAX_SIGNIFICANT_DIGITS) {
        throw new FunctionException("Number has too many digits at position " + start);
      }
      long mantissaExp = (long) (intPart.length() - 1) - firstNonZero;
      long expVal = 0L;
      if (expPart != null) {
        boolean neg = expPart.charAt(0) == '-';
        int s = (expPart.charAt(0) == '+' || expPart.charAt(0) == '-') ? 1 : 0;
        while (s < expPart.length() && expPart.charAt(s) == '0') {
          s++;
        }
        int rem = expPart.length() - s;
        if (rem > 10) {
          throw new FunctionException(
              (neg ? "Number is too small" : "Number is too large") + " at position " + start);
        }
        if (rem > 0) {
          long mag = Long.parseLong(expPart.substring(s));
          expVal = neg ? -mag : mag;
        }
      }
      long sciExp = mantissaExp + expVal;
      if (sciExp > MAX_EXPONENT) {
        throw new FunctionException("Number is too large at position " + start);
      }
      if (sciExp < MIN_EXPONENT) {
        throw new FunctionException("Number is too small at position " + start);
      }
      return FnSupport.normalizeNumber(new BigDecimal(text.substring(start, pos)));
    }
  }
}
