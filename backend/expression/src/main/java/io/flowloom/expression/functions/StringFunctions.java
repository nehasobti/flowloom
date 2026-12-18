package io.flowloom.expression.functions;

import static io.flowloom.expression.FunctionCategory.STRING;
import static io.flowloom.expression.ParamSpec.optional;
import static io.flowloom.expression.ParamSpec.required;
import static io.flowloom.expression.ValueType.ARRAY;
import static io.flowloom.expression.ValueType.BOOLEAN;
import static io.flowloom.expression.ValueType.NULL;
import static io.flowloom.expression.ValueType.NUMBER;
import static io.flowloom.expression.functions.FnSupport.chargeChars;
import static io.flowloom.expression.functions.FnSupport.fn;
import static io.flowloom.expression.functions.FnSupport.optionalInt;
import static io.flowloom.expression.functions.FnSupport.optionalString;
import static io.flowloom.expression.functions.FnSupport.requireArray;
import static io.flowloom.expression.functions.FnSupport.requireInt;
import static io.flowloom.expression.functions.FnSupport.requireString;

import io.flowloom.expression.ExpressionFunction;
import io.flowloom.expression.FunctionException;
import io.flowloom.expression.FunctionSignature;
import io.flowloom.expression.ValueType;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Set;

final class StringFunctions {

  private StringFunctions() {}

  static List<ExpressionFunction> all() {
    return List.of(
        upper(),
        lower(),
        trim(),
        trimStart(),
        trimEnd(),
        capitalize(),
        titleCase(),
        split(),
        join(),
        replace(),
        slug(),
        startsWith(),
        endsWith(),
        padStart(),
        padEnd(),
        substring(),
        regexMatch(),
        regexExtract(),
        regexReplace());
  }

  private static ExpressionFunction upper() {
    FunctionSignature sig =
        new FunctionSignature(
            "upper",
            STRING,
            List.of(required("text", ValueType.STRING)),
            Set.of(ValueType.STRING),
            "Converts text to uppercase.",
            "upper('hello')",
            "\"HELLO\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          chargeChars(ctx, s.length());
          return s.toUpperCase(Locale.ROOT);
        });
  }

  private static ExpressionFunction lower() {
    FunctionSignature sig =
        new FunctionSignature(
            "lower",
            STRING,
            List.of(required("text", ValueType.STRING)),
            Set.of(ValueType.STRING),
            "Converts text to lowercase.",
            "lower('HELLO')",
            "\"hello\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          chargeChars(ctx, s.length());
          return s.toLowerCase(Locale.ROOT);
        });
  }

  private static ExpressionFunction trim() {
    FunctionSignature sig =
        new FunctionSignature(
            "trim",
            STRING,
            List.of(required("text", ValueType.STRING)),
            Set.of(ValueType.STRING),
            "Removes leading and trailing whitespace.",
            "trim('  hi  ')",
            "\"hi\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          chargeChars(ctx, s.length());
          return s.strip();
        });
  }

  private static ExpressionFunction trimStart() {
    FunctionSignature sig =
        new FunctionSignature(
            "trimStart",
            STRING,
            List.of(required("text", ValueType.STRING)),
            Set.of(ValueType.STRING),
            "Removes leading whitespace.",
            "trimStart('  hi  ')",
            "\"hi  \"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          chargeChars(ctx, s.length());
          return s.stripLeading();
        });
  }

  private static ExpressionFunction trimEnd() {
    FunctionSignature sig =
        new FunctionSignature(
            "trimEnd",
            STRING,
            List.of(required("text", ValueType.STRING)),
            Set.of(ValueType.STRING),
            "Removes trailing whitespace.",
            "trimEnd('  hi  ')",
            "\"  hi\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          chargeChars(ctx, s.length());
          return s.stripTrailing();
        });
  }

  private static ExpressionFunction capitalize() {
    FunctionSignature sig =
        new FunctionSignature(
            "capitalize",
            STRING,
            List.of(required("text", ValueType.STRING)),
            Set.of(ValueType.STRING),
            "Uppercases the first character of text.",
            "capitalize('hello world')",
            "\"Hello world\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          chargeChars(ctx, s.length());
          if (s.isEmpty()) {
            return "";
          }
          int firstCp = s.codePointAt(0);
          int charCount = Character.charCount(firstCp);
          String head = new String(Character.toChars(firstCp)).toUpperCase(Locale.ROOT);
          return head + s.substring(charCount);
        });
  }

  private static ExpressionFunction titleCase() {
    FunctionSignature sig =
        new FunctionSignature(
            "titleCase",
            STRING,
            List.of(required("text", ValueType.STRING)),
            Set.of(ValueType.STRING),
            "Capitalizes the first letter of each word.",
            "titleCase('hello world')",
            "\"Hello World\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          chargeChars(ctx, s.length());
          StringBuilder sb = new StringBuilder(s.length());
          boolean startOfWord = true;
          for (int i = 0; i < s.length(); ) {
            int cp = s.codePointAt(i);
            int count = Character.charCount(cp);
            if (Character.isLetterOrDigit(cp)) {
              String piece = s.substring(i, i + count);
              sb.append(
                  startOfWord ? piece.toUpperCase(Locale.ROOT) : piece.toLowerCase(Locale.ROOT));
              startOfWord = false;
            } else {
              sb.appendCodePoint(cp);
              startOfWord = true;
            }
            i += count;
          }
          return sb.toString();
        });
  }

  private static ExpressionFunction split() {
    FunctionSignature sig =
        new FunctionSignature(
            "split",
            STRING,
            List.of(required("text", ValueType.STRING), required("separator", ValueType.STRING)),
            Set.of(ARRAY),
            "Splits text by a literal separator, or into characters when separator is empty.",
            "split('a,b,c', ',')",
            "[\"a\",\"b\",\"c\"]");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          String sep = requireString(sig, args, 1);
          chargeChars(ctx, s.length());
          if (sep.isEmpty()) {
            int cpCount = s.codePointCount(0, s.length());
            ctx.checkArrayLength(cpCount);
            List<Object> out = new ArrayList<>(cpCount);
            for (int i = 0; i < s.length(); ) {
              int cp = s.codePointAt(i);
              int count = Character.charCount(cp);
              out.add(s.substring(i, i + count));
              i += count;
            }
            return Collections.unmodifiableList(out);
          }
          List<Object> out = new ArrayList<>();
          int start = 0;
          while (true) {
            int idx = s.indexOf(sep, start);
            ctx.checkArrayLength(out.size() + 1);
            if (idx < 0) {
              out.add(s.substring(start));
              break;
            }
            out.add(s.substring(start, idx));
            start = idx + sep.length();
          }
          return Collections.unmodifiableList(out);
        });
  }

  private static ExpressionFunction join() {
    FunctionSignature sig =
        new FunctionSignature(
            "join",
            STRING,
            List.of(required("items", ARRAY), required("separator", ValueType.STRING)),
            Set.of(ValueType.STRING),
            "Joins array elements into a string separated by separator.",
            "join(['a', 'b', 'c'], '-')",
            "\"a-b-c\"");
    return fn(
        sig,
        (args, ctx) -> {
          List<?> items = requireArray(sig, args, 0);
          String sep = requireString(sig, args, 1);
          StringBuilder sb = new StringBuilder();
          for (int i = 0; i < items.size(); i++) {
            ctx.chargeSteps(1);
            if (i > 0) {
              ctx.checkStringLength(sb.length() + sep.length());
              sb.append(sep);
            }
            String part = FnSupport.toText(items.get(i), ctx);
            ctx.checkStringLength(sb.length() + part.length());
            sb.append(part);
          }
          return sb.toString();
        });
  }

  private static ExpressionFunction replace() {
    FunctionSignature sig =
        new FunctionSignature(
            "replace",
            STRING,
            List.of(
                required("text", ValueType.STRING),
                required("find", ValueType.STRING),
                required("replacement", ValueType.STRING)),
            Set.of(ValueType.STRING),
            "Replaces all literal occurrences of find with replacement.",
            "replace('a-b-c', '-', '_')",
            "\"a_b_c\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          String find = requireString(sig, args, 1);
          String repl = requireString(sig, args, 2);
          chargeChars(ctx, s.length());
          if (find.isEmpty()) {
            return s;
          }
          StringBuilder sb = new StringBuilder();
          int pos = 0;
          while (true) {
            int idx = s.indexOf(find, pos);
            if (idx < 0) {
              ctx.checkStringLength(sb.length() + (s.length() - pos));
              sb.append(s, pos, s.length());
              break;
            }
            ctx.chargeSteps(1);
            int nextLen = sb.length() + (idx - pos) + repl.length();
            ctx.checkStringLength(nextLen);
            sb.append(s, pos, idx).append(repl);
            pos = idx + find.length();
          }
          return sb.toString();
        });
  }

  private static ExpressionFunction slug() {
    FunctionSignature sig =
        new FunctionSignature(
            "slug",
            STRING,
            List.of(required("text", ValueType.STRING)),
            Set.of(ValueType.STRING),
            "Converts text to a lowercase ASCII URL slug.",
            "slug('Café Crème!')",
            "\"cafe-creme\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          chargeChars(ctx, s.length());
          String decomposed = Normalizer.normalize(s, Normalizer.Form.NFD);
          StringBuilder sb = new StringBuilder(decomposed.length());
          boolean pendingDash = false;
          for (int i = 0; i < decomposed.length(); ) {
            int cp = decomposed.codePointAt(i);
            i += Character.charCount(cp);
            if (Character.getType(cp) == Character.NON_SPACING_MARK) {
              continue;
            }
            char lower = (char) Character.toLowerCase(cp);
            if ((lower >= 'a' && lower <= 'z') || (lower >= '0' && lower <= '9')) {
              if (pendingDash && !sb.isEmpty()) {
                sb.append('-');
              }
              pendingDash = false;
              sb.append(lower);
            } else {
              pendingDash = true;
            }
          }
          return sb.toString();
        });
  }

  private static ExpressionFunction startsWith() {
    FunctionSignature sig =
        new FunctionSignature(
            "startsWith",
            STRING,
            List.of(required("text", ValueType.STRING), required("prefix", ValueType.STRING)),
            Set.of(BOOLEAN),
            "Returns true if text starts with prefix.",
            "startsWith('flowloom', 'flow')",
            "true");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          String prefix = requireString(sig, args, 1);
          chargeChars(ctx, prefix.length());
          return s.startsWith(prefix);
        });
  }

  private static ExpressionFunction endsWith() {
    FunctionSignature sig =
        new FunctionSignature(
            "endsWith",
            STRING,
            List.of(required("text", ValueType.STRING), required("suffix", ValueType.STRING)),
            Set.of(BOOLEAN),
            "Returns true if text ends with suffix.",
            "endsWith('flowloom', 'loom')",
            "true");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          String suffix = requireString(sig, args, 1);
          chargeChars(ctx, suffix.length());
          return s.endsWith(suffix);
        });
  }

  private static ExpressionFunction padStart() {
    FunctionSignature sig =
        new FunctionSignature(
            "padStart",
            STRING,
            List.of(
                required("text", ValueType.STRING),
                required("length", NUMBER),
                optional("pad", ValueType.STRING)),
            Set.of(ValueType.STRING),
            "Pads the start of text to length code points using pad (default space).",
            "padStart('42', 5, '0')",
            "\"00042\"");
    return fn(sig, (args, ctx) -> pad(sig, args, ctx, true));
  }

  private static ExpressionFunction padEnd() {
    FunctionSignature sig =
        new FunctionSignature(
            "padEnd",
            STRING,
            List.of(
                required("text", ValueType.STRING),
                required("length", NUMBER),
                optional("pad", ValueType.STRING)),
            Set.of(ValueType.STRING),
            "Pads the end of text to length code points using pad (default space).",
            "padEnd('hi', 5, '.')",
            "\"hi...\"");
    return fn(sig, (args, ctx) -> pad(sig, args, ctx, false));
  }

  private static String pad(
      FunctionSignature sig,
      List<Object> args,
      io.flowloom.expression.CallContext ctx,
      boolean atStart) {
    String s = requireString(sig, args, 0);
    int targetCp = requireInt(sig, args, 1);
    String padStr = optionalString(sig, args, 2, " ");
    if (targetCp < 0) {
      throw new FunctionException(sig.name() + ": length must be >= 0");
    }
    if (padStr.isEmpty()) {
      throw new FunctionException(sig.name() + ": pad string must not be empty");
    }
    int currentCp = s.codePointCount(0, s.length());
    if (targetCp <= currentCp) {
      return s;
    }
    int neededCp = targetCp - currentCp;
    int padCpLen = padStr.codePointCount(0, padStr.length());
    long repeats = neededCp / (long) padCpLen;
    int remCp = neededCp % padCpLen;
    int remUtf16 = remCp == 0 ? 0 : padStr.offsetByCodePoints(0, remCp);
    long totalUtf16 = (long) s.length() + repeats * padStr.length() + remUtf16;
    if (totalUtf16 > Integer.MAX_VALUE) {
      ctx.checkStringLength(Integer.MAX_VALUE);
    }
    ctx.checkStringLength((int) totalUtf16);
    chargeChars(ctx, (int) totalUtf16);

    StringBuilder padBuf = new StringBuilder((int) (totalUtf16 - s.length()));
    for (long i = 0; i < repeats; i++) {
      padBuf.append(padStr);
    }
    if (remUtf16 > 0) {
      padBuf.append(padStr, 0, remUtf16);
    }
    return atStart ? padBuf + s : s + padBuf;
  }

  private static ExpressionFunction substring() {
    FunctionSignature sig =
        new FunctionSignature(
            "substring",
            STRING,
            List.of(
                required("text", ValueType.STRING),
                required("start", NUMBER),
                optional("end", NUMBER)),
            Set.of(ValueType.STRING),
            "Extracts a code-point slice of text using Python-style negative indices.",
            "substring('hello', 1, 4)",
            "\"ell\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          int cpCount = s.codePointCount(0, s.length());
          int start = requireInt(sig, args, 1);
          int end = optionalInt(sig, args, 2, cpCount);
          if (start < 0) {
            start = cpCount + start;
          }
          if (end < 0) {
            end = cpCount + end;
          }
          start = Math.max(0, Math.min(start, cpCount));
          end = Math.max(0, Math.min(end, cpCount));
          if (end <= start) {
            return "";
          }
          int uStart = s.offsetByCodePoints(0, start);
          int uEnd = s.offsetByCodePoints(uStart, end - start);
          chargeChars(ctx, uEnd - uStart);
          return s.substring(uStart, uEnd);
        });
  }

  private static ExpressionFunction regexMatch() {
    FunctionSignature sig =
        new FunctionSignature(
            "regexMatch",
            STRING,
            List.of(
                required("text", ValueType.STRING),
                required("pattern", ValueType.STRING),
                optional("flags", ValueType.STRING)),
            Set.of(BOOLEAN),
            "Returns true if pattern matches anywhere in text.",
            "regexMatch('Order #123', '#\\\\d+')",
            "true");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          String pat = requireString(sig, args, 1);
          String flags = optionalString(sig, args, 2, "");
          return SafeRegex.matches(s, pat, flags, ctx);
        });
  }

  private static ExpressionFunction regexExtract() {
    FunctionSignature sig =
        new FunctionSignature(
            "regexExtract",
            STRING,
            List.of(
                required("text", ValueType.STRING),
                required("pattern", ValueType.STRING),
                optional("group", NUMBER),
                optional("flags", ValueType.STRING)),
            Set.of(ValueType.STRING, NULL),
            "Extracts the matched text or capturing group from text, or null if no match.",
            "regexExtract('Order #123', '#(\\\\d+)', 1)",
            "\"123\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          String pat = requireString(sig, args, 1);
          int group = optionalInt(sig, args, 2, 0);
          String flags = optionalString(sig, args, 3, "");
          return SafeRegex.extract(s, pat, group, flags, ctx);
        });
  }

  private static ExpressionFunction regexReplace() {
    FunctionSignature sig =
        new FunctionSignature(
            "regexReplace",
            STRING,
            List.of(
                required("text", ValueType.STRING),
                required("pattern", ValueType.STRING),
                required("replacement", ValueType.STRING),
                optional("flags", ValueType.STRING)),
            Set.of(ValueType.STRING),
            "Replaces matches of pattern with replacement supporting $1 group references.",
            "regexReplace('2026-12-18', '(\\\\d{4})-(\\\\d{2})-(\\\\d{2})', '$3/$2/$1')",
            "\"18/12/2026\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          String pat = requireString(sig, args, 1);
          String repl = requireString(sig, args, 2);
          String flags = optionalString(sig, args, 3, "");
          return SafeRegex.replace(s, pat, repl, flags, ctx);
        });
  }
}
