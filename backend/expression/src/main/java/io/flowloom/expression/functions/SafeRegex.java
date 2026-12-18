package io.flowloom.expression.functions;

import io.flowloom.expression.CallContext;
import io.flowloom.expression.FunctionException;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

/** Bounded, ReDoS-safe regular expression compilation, caching, and matching. */
final class SafeRegex {

  static final int MAX_PATTERN_LENGTH = 500;
  static final int MAX_CHAR_ACCESSES = 1_000_000;
  private static final int CACHE_SIZE = 256;

  private static final Map<String, Pattern> CACHE =
      Collections.synchronizedMap(
          new LinkedHashMap<>(CACHE_SIZE, 0.75f, true) {
            private static final long serialVersionUID = 1L;

            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Pattern> eldest) {
              return size() > CACHE_SIZE;
            }
          });

  private SafeRegex() {}

  static Pattern compile(String pattern, String flagsStr) {
    if (pattern.length() > MAX_PATTERN_LENGTH) {
      throw new FunctionException(
          "Pattern exceeds maximum length of " + MAX_PATTERN_LENGTH + " characters");
    }
    int flags = parseFlags(flagsStr);
    String key = flags + "\0" + pattern;
    Pattern cached = CACHE.get(key);
    if (cached != null) {
      return cached;
    }
    try {
      Pattern compiled = Pattern.compile(pattern, flags);
      CACHE.put(key, compiled);
      return compiled;
    } catch (PatternSyntaxException e) {
      throw new FunctionException("Invalid pattern: " + e.getDescription());
    }
  }

  static boolean matches(String text, String patternStr, String flagsStr, CallContext ctx) {
    FnSupport.chargeChars(ctx, text.length());
    Pattern pattern = compile(patternStr, flagsStr);
    BudgetedCharSequence seq = new BudgetedCharSequence(text, MAX_CHAR_ACCESSES);
    try {
      return pattern.matcher(seq).find();
    } catch (RegexBudgetExceededException e) {
      throw new FunctionException("Pattern is too complex for this text");
    } finally {
      chargeRegexWork(seq, ctx);
    }
  }

  static String extract(
      String text, String patternStr, int group, String flagsStr, CallContext ctx) {
    FnSupport.chargeChars(ctx, text.length());
    Pattern pattern = compile(patternStr, flagsStr);
    BudgetedCharSequence seq = new BudgetedCharSequence(text, MAX_CHAR_ACCESSES);
    try {
      Matcher m = pattern.matcher(seq);
      if (group < 0 || group > m.groupCount()) {
        throw new FunctionException(
            "Group " + group + " does not exist (pattern has " + m.groupCount() + " group(s))");
      }
      if (!m.find()) {
        return null;
      }
      return m.group(group);
    } catch (RegexBudgetExceededException e) {
      throw new FunctionException("Pattern is too complex for this text");
    } finally {
      chargeRegexWork(seq, ctx);
    }
  }

  static String replace(
      String text, String patternStr, String replacement, String flagsStr, CallContext ctx) {
    FnSupport.chargeChars(ctx, text.length());
    Pattern pattern = compile(patternStr, flagsStr);
    BudgetedCharSequence seq = new BudgetedCharSequence(text, MAX_CHAR_ACCESSES);
    try {
      Matcher m = pattern.matcher(seq);
      int groupCount = m.groupCount();
      validateReplacement(replacement, groupCount);
      StringBuilder sb = new StringBuilder();
      int lastEnd = 0;
      while (m.find()) {
        ctx.chargeSteps(1);
        int start = m.start();
        int end = m.end();
        ctx.checkStringLength(sb.length() + (start - lastEnd));
        sb.append(text, lastEnd, start);
        appendExpanded(sb, replacement, m, groupCount, ctx);
        lastEnd = end;
      }
      ctx.checkStringLength(sb.length() + (text.length() - lastEnd));
      sb.append(text, lastEnd, text.length());
      return sb.toString();
    } catch (RegexBudgetExceededException e) {
      throw new FunctionException("Pattern is too complex for this text");
    } finally {
      chargeRegexWork(seq, ctx);
    }
  }

  private static void chargeRegexWork(BudgetedCharSequence seq, CallContext ctx) {
    int used = seq.accessesUsed();
    if (used > 0) {
      ctx.chargeSteps((used + 999) / 1000);
    }
  }

  private static void validateReplacement(String repl, int groupCount) {
    int len = repl.length();
    for (int i = 0; i < len; i++) {
      if (repl.charAt(i) != '$') {
        continue;
      }
      if (i + 1 >= len) {
        throw new FunctionException("Invalid replacement: trailing '$'");
      }
      char next = repl.charAt(i + 1);
      if (next == '$') {
        i++;
        continue;
      }
      if (next < '0' || next > '9') {
        throw new FunctionException("Invalid replacement reference '$" + next + "'");
      }
      int g = 0;
      int j = i + 1;
      while (j < len && repl.charAt(j) >= '0' && repl.charAt(j) <= '9') {
        int nextG = g * 10 + (repl.charAt(j) - '0');
        if (nextG > groupCount) {
          break;
        }
        g = nextG;
        j++;
      }
      if (j == i + 1) {
        int bad = next - '0';
        throw new FunctionException(
            "Invalid replacement group $" + bad + " (pattern has " + groupCount + " group(s))");
      }
      if (j < len && repl.charAt(j) >= '0' && repl.charAt(j) <= '9') {
        throw new FunctionException(
            "Invalid replacement group $"
                + repl.substring(i + 1, j + 1)
                + " (pattern has "
                + groupCount
                + " group(s))");
      }
      i = j - 1;
    }
  }

  private static void appendExpanded(
      StringBuilder sb, String repl, Matcher m, int groupCount, CallContext ctx) {
    int len = repl.length();
    for (int i = 0; i < len; i++) {
      char c = repl.charAt(i);
      if (c != '$') {
        ctx.checkStringLength(sb.length() + 1);
        sb.append(c);
        continue;
      }
      char next = repl.charAt(i + 1);
      if (next == '$') {
        ctx.checkStringLength(sb.length() + 1);
        sb.append('$');
        i++;
        continue;
      }
      int g = 0;
      int j = i + 1;
      while (j < len && repl.charAt(j) >= '0' && repl.charAt(j) <= '9') {
        int nextG = g * 10 + (repl.charAt(j) - '0');
        if (nextG > groupCount) {
          break;
        }
        g = nextG;
        j++;
      }
      String val = m.group(g);
      if (val != null) {
        ctx.checkStringLength(sb.length() + val.length());
        sb.append(val);
      }
      i = j - 1;
    }
  }

  private static int parseFlags(String flagsStr) {
    if (flagsStr == null || flagsStr.isEmpty()) {
      return 0;
    }
    int flags = 0;
    for (int i = 0; i < flagsStr.length(); i++) {
      char c = flagsStr.charAt(i);
      switch (c) {
        case 'i' -> flags |= Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
        case 'm' -> flags |= Pattern.MULTILINE;
        case 's' -> flags |= Pattern.DOTALL;
        default -> throw new FunctionException("Invalid regex flag '" + c + "' (allowed: i, m, s)");
      }
    }
    return flags;
  }

  private static final class RegexBudgetExceededException extends RuntimeException {
    private static final long serialVersionUID = 1L;
  }

  private static final class BudgetedCharSequence implements CharSequence {
    private final String delegate;
    private final int start;
    private final int end;
    private final int budget;
    private final int[] remaining;

    private BudgetedCharSequence(String delegate, int budget) {
      this(delegate, 0, delegate.length(), budget, new int[] {budget});
    }

    private BudgetedCharSequence(String delegate, int start, int end, int budget, int[] remaining) {
      this.delegate = delegate;
      this.start = start;
      this.end = end;
      this.budget = budget;
      this.remaining = remaining;
    }

    int accessesUsed() {
      return budget - Math.max(0, remaining[0]);
    }

    @Override
    public int length() {
      return end - start;
    }

    @Override
    public char charAt(int index) {
      if (--remaining[0] < 0) {
        throw new RegexBudgetExceededException();
      }
      return delegate.charAt(start + index);
    }

    @Override
    public CharSequence subSequence(int s, int e) {
      return new BudgetedCharSequence(delegate, start + s, start + e, budget, remaining);
    }

    @Override
    public String toString() {
      return delegate.substring(start, end);
    }
  }
}
