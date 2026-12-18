package io.flowloom.expression.functions;

import static io.flowloom.expression.FunctionCategory.DATE;
import static io.flowloom.expression.ParamSpec.optional;
import static io.flowloom.expression.ParamSpec.required;
import static io.flowloom.expression.ValueType.NUMBER;
import static io.flowloom.expression.ValueType.STRING;
import static io.flowloom.expression.functions.FnSupport.fn;
import static io.flowloom.expression.functions.FnSupport.optionalString;
import static io.flowloom.expression.functions.FnSupport.requireInt;
import static io.flowloom.expression.functions.FnSupport.requireString;

import io.flowloom.expression.ExpressionFunction;
import io.flowloom.expression.FunctionException;
import io.flowloom.expression.FunctionSignature;
import java.math.BigDecimal;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAccessor;
import java.time.temporal.TemporalQueries;
import java.util.List;
import java.util.Locale;
import java.util.Set;

final class DateFunctions {

  private static final int MAX_PATTERN_LENGTH = 100;
  private static final int MIN_YEAR = 1;
  private static final int MAX_YEAR = 9999;

  private static final DateTimeFormatter ISO_UTC_MILLIS =
      DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT)
          .withZone(ZoneOffset.UTC);
  private static final DateTimeFormatter ISO_OFFSET_MILLIS =
      DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSSxxx", Locale.ROOT);

  private DateFunctions() {}

  static List<ExpressionFunction> all() {
    return List.of(
        now(),
        today(),
        parseDate(),
        formatDate(),
        addDays(),
        addHours(),
        addMinutes(),
        addMonths(),
        diff(),
        startOfDay(),
        dayOfWeek());
  }

  private static ExpressionFunction now() {
    FunctionSignature sig =
        new FunctionSignature(
            "now",
            DATE,
            List.of(),
            Set.of(STRING),
            "Returns the current UTC timestamp as an ISO-8601 string with milliseconds.",
            "now()",
            "\"2026-06-15T12:00:00.000Z\"");
    return fn(
        sig,
        (args, ctx) -> {
          ZonedDateTime zdt = Instant.now(ctx.clock()).atZone(ZoneOffset.UTC);
          validateYear(zdt);
          return ISO_UTC_MILLIS.format(zdt);
        });
  }

  private static ExpressionFunction today() {
    FunctionSignature sig =
        new FunctionSignature(
            "today",
            DATE,
            List.of(optional("tz", STRING)),
            Set.of(STRING),
            "Returns today's date (YYYY-MM-DD) in the given IANA time zone (default UTC).",
            "today()",
            "\"2026-06-15\"");
    return fn(
        sig,
        (args, ctx) -> {
          ZoneId zone = parseZone(optionalString(sig, args, 0, "UTC"));
          ZonedDateTime zdt = Instant.now(ctx.clock()).atZone(zone);
          validateYear(zdt);
          return zdt.toLocalDate().toString();
        });
  }

  private static ExpressionFunction parseDate() {
    FunctionSignature sig =
        new FunctionSignature(
            "parseDate",
            DATE,
            List.of(required("text", STRING), optional("pattern", STRING), optional("tz", STRING)),
            Set.of(STRING),
            "Parses an ISO-8601 or custom-pattern date string into an ISO-8601 timestamp.",
            "parseDate('2026-06-15 14:30', 'yyyy-MM-dd HH:mm')",
            "\"2026-06-15T14:30:00.000Z\"");
    return fn(
        sig,
        (args, ctx) -> {
          String text = requireString(sig, args, 0);
          String pattern = args.size() >= 2 ? requireString(sig, args, 1) : null;
          boolean explicitTz = args.size() >= 3;
          ZoneId zone = parseZone(explicitTz ? requireString(sig, args, 2) : "UTC");
          ZonedDateTime zdt =
              pattern == null ? parseIso(text, zone) : parseWithPattern(text, pattern, zone);
          validateYear(zdt);
          return formatOutput(zdt, explicitTz, zone);
        });
  }

  private static ExpressionFunction formatDate() {
    FunctionSignature sig =
        new FunctionSignature(
            "formatDate",
            DATE,
            List.of(required("date", STRING), required("pattern", STRING), optional("tz", STRING)),
            Set.of(STRING),
            "Formats an ISO-8601 date string using a DateTimeFormatter pattern in Locale.ROOT.",
            "formatDate('2026-06-15T12:30:00.000Z', 'yyyy/MM/dd HH:mm')",
            "\"2026/06/15 12:30\"");
    return fn(
        sig,
        (args, ctx) -> {
          String dateStr = requireString(sig, args, 0);
          String pattern = requireString(sig, args, 1);
          ZoneId zone = parseZone(optionalString(sig, args, 2, "UTC"));
          DateTimeFormatter fmt = compileFormatter(pattern);
          ZonedDateTime zdt = parseIso(dateStr, ZoneOffset.UTC).withZoneSameInstant(zone);
          validateYear(zdt);
          try {
            String formatted = fmt.format(zdt);
            ctx.checkStringLength(formatted.length());
            return formatted;
          } catch (DateTimeException e) {
            throw new FunctionException("formatDate: failed to format date: " + e.getMessage());
          }
        });
  }

  private static ExpressionFunction addDays() {
    FunctionSignature sig =
        new FunctionSignature(
            "addDays",
            DATE,
            List.of(required("date", STRING), required("days", NUMBER), optional("tz", STRING)),
            Set.of(STRING),
            "Adds calendar days in the given time zone, preserving local time across DST.",
            "addDays('2026-06-15T12:00:00.000Z', 3)",
            "\"2026-06-18T12:00:00.000Z\"");
    return fn(
        sig,
        (args, ctx) -> {
          String dateStr = requireString(sig, args, 0);
          int days = requireInt(sig, args, 1);
          boolean explicitTz = args.size() >= 3;
          ZoneId zone = parseZone(explicitTz ? requireString(sig, args, 2) : "UTC");
          ZonedDateTime zdt = parseIso(dateStr, zone).withZoneSameInstant(zone).plusDays(days);
          validateYear(zdt);
          return formatOutput(zdt, explicitTz, zone);
        });
  }

  private static ExpressionFunction addHours() {
    FunctionSignature sig =
        new FunctionSignature(
            "addHours",
            DATE,
            List.of(required("date", STRING), required("hours", NUMBER), optional("tz", STRING)),
            Set.of(STRING),
            "Adds elapsed hours to an ISO-8601 date.",
            "addHours('2026-06-15T12:00:00.000Z', 5)",
            "\"2026-06-15T17:00:00.000Z\"");
    return fn(
        sig,
        (args, ctx) -> {
          String dateStr = requireString(sig, args, 0);
          int hours = requireInt(sig, args, 1);
          boolean explicitTz = args.size() >= 3;
          ZoneId zone = parseZone(explicitTz ? requireString(sig, args, 2) : "UTC");
          Instant instant = parseIso(dateStr, zone).toInstant().plus(hours, ChronoUnit.HOURS);
          ZonedDateTime zdt = instant.atZone(zone);
          validateYear(zdt);
          return formatOutput(zdt, explicitTz, zone);
        });
  }

  private static ExpressionFunction addMinutes() {
    FunctionSignature sig =
        new FunctionSignature(
            "addMinutes",
            DATE,
            List.of(required("date", STRING), required("minutes", NUMBER), optional("tz", STRING)),
            Set.of(STRING),
            "Adds elapsed minutes to an ISO-8601 date.",
            "addMinutes('2026-06-15T12:00:00.000Z', 45)",
            "\"2026-06-15T12:45:00.000Z\"");
    return fn(
        sig,
        (args, ctx) -> {
          String dateStr = requireString(sig, args, 0);
          int minutes = requireInt(sig, args, 1);
          boolean explicitTz = args.size() >= 3;
          ZoneId zone = parseZone(explicitTz ? requireString(sig, args, 2) : "UTC");
          Instant instant = parseIso(dateStr, zone).toInstant().plus(minutes, ChronoUnit.MINUTES);
          ZonedDateTime zdt = instant.atZone(zone);
          validateYear(zdt);
          return formatOutput(zdt, explicitTz, zone);
        });
  }

  private static ExpressionFunction addMonths() {
    FunctionSignature sig =
        new FunctionSignature(
            "addMonths",
            DATE,
            List.of(required("date", STRING), required("months", NUMBER), optional("tz", STRING)),
            Set.of(STRING),
            "Adds calendar months in the given time zone, preserving local time across DST.",
            "addMonths('2026-01-31T12:00:00.000Z', 1)",
            "\"2026-02-28T12:00:00.000Z\"");
    return fn(
        sig,
        (args, ctx) -> {
          String dateStr = requireString(sig, args, 0);
          int months = requireInt(sig, args, 1);
          boolean explicitTz = args.size() >= 3;
          ZoneId zone = parseZone(explicitTz ? requireString(sig, args, 2) : "UTC");
          ZonedDateTime zdt = parseIso(dateStr, zone).withZoneSameInstant(zone).plusMonths(months);
          validateYear(zdt);
          return formatOutput(zdt, explicitTz, zone);
        });
  }

  private static ExpressionFunction diff() {
    FunctionSignature sig =
        new FunctionSignature(
            "diff",
            DATE,
            List.of(required("from", STRING), required("to", STRING), required("unit", STRING)),
            Set.of(NUMBER),
            "Returns (to - from) in days, hours, minutes, seconds, or months, truncated toward zero.",
            "diff('2026-06-15T00:00:00.000Z', '2026-06-18T12:00:00.000Z', 'days')",
            "3");
    return fn(
        sig,
        (args, ctx) -> {
          ZonedDateTime a =
              parseIso(requireString(sig, args, 0), ZoneOffset.UTC)
                  .withZoneSameInstant(ZoneOffset.UTC);
          ZonedDateTime b =
              parseIso(requireString(sig, args, 1), ZoneOffset.UTC)
                  .withZoneSameInstant(ZoneOffset.UTC);
          validateYear(a);
          validateYear(b);
          String unit = requireString(sig, args, 2);
          long delta =
              switch (unit) {
                case "days" -> ChronoUnit.DAYS.between(a, b);
                case "hours" -> ChronoUnit.HOURS.between(a, b);
                case "minutes" -> ChronoUnit.MINUTES.between(a, b);
                case "seconds" -> ChronoUnit.SECONDS.between(a, b);
                case "months" -> ChronoUnit.MONTHS.between(a, b);
                default ->
                    throw new FunctionException(
                        "diff: invalid unit '"
                            + unit
                            + "' (allowed: days, hours, minutes, seconds, months)");
              };
          return BigDecimal.valueOf(delta);
        });
  }

  private static ExpressionFunction startOfDay() {
    FunctionSignature sig =
        new FunctionSignature(
            "startOfDay",
            DATE,
            List.of(required("date", STRING), optional("tz", STRING)),
            Set.of(STRING),
            "Returns the start of the day (00:00:00.000) for date in the given time zone.",
            "startOfDay('2026-06-15T14:30:00.000Z')",
            "\"2026-06-15T00:00:00.000Z\"");
    return fn(
        sig,
        (args, ctx) -> {
          String dateStr = requireString(sig, args, 0);
          boolean explicitTz = args.size() >= 2;
          ZoneId zone = parseZone(explicitTz ? requireString(sig, args, 1) : "UTC");
          ZonedDateTime zdt =
              parseIso(dateStr, zone).withZoneSameInstant(zone).toLocalDate().atStartOfDay(zone);
          validateYear(zdt);
          return formatOutput(zdt, explicitTz, zone);
        });
  }

  private static ExpressionFunction dayOfWeek() {
    FunctionSignature sig =
        new FunctionSignature(
            "dayOfWeek",
            DATE,
            List.of(required("date", STRING), optional("tz", STRING)),
            Set.of(NUMBER),
            "Returns the ISO day of week (1 = Monday .. 7 = Sunday) in the given time zone.",
            "dayOfWeek('2026-06-15T12:00:00.000Z')",
            "1");
    return fn(
        sig,
        (args, ctx) -> {
          String dateStr = requireString(sig, args, 0);
          ZoneId zone = parseZone(optionalString(sig, args, 1, "UTC"));
          ZonedDateTime zdt = parseIso(dateStr, zone).withZoneSameInstant(zone);
          validateYear(zdt);
          return BigDecimal.valueOf(zdt.getDayOfWeek().getValue());
        });
  }

  private static ZoneId parseZone(String tz) {
    try {
      return ZoneId.of(tz);
    } catch (DateTimeException e) {
      throw new FunctionException("Invalid time zone '" + tz + "'");
    }
  }

  private static DateTimeFormatter compileFormatter(String pattern) {
    if (pattern.length() > MAX_PATTERN_LENGTH) {
      throw new FunctionException(
          "Date pattern exceeds maximum length of " + MAX_PATTERN_LENGTH + " characters");
    }
    try {
      return DateTimeFormatter.ofPattern(pattern, Locale.ROOT);
    } catch (IllegalArgumentException e) {
      throw new FunctionException("Invalid date pattern: " + e.getMessage());
    }
  }

  private static ZonedDateTime parseIso(String text, ZoneId defaultZone) {
    try {
      return OffsetDateTime.parse(text).toZonedDateTime();
    } catch (DateTimeParseException ignored) {
      // try next ISO form
    }
    try {
      return ZonedDateTime.parse(text);
    } catch (DateTimeParseException ignored) {
      // try local date-time
    }
    try {
      return LocalDateTime.parse(text).atZone(defaultZone);
    } catch (DateTimeParseException ignored) {
      // try local date
    }
    try {
      return LocalDate.parse(text).atStartOfDay(defaultZone);
    } catch (DateTimeParseException e) {
      throw new FunctionException("Invalid ISO-8601 date '" + text + "'");
    }
  }

  private static ZonedDateTime parseWithPattern(String text, String pattern, ZoneId defaultZone) {
    DateTimeFormatter fmt = compileFormatter(pattern);
    try {
      TemporalAccessor parsed = fmt.parse(text);
      ZoneId zone = parsed.query(TemporalQueries.zone());
      LocalDate date = parsed.query(TemporalQueries.localDate());
      java.time.LocalTime time = parsed.query(TemporalQueries.localTime());
      if (date == null) {
        throw new FunctionException("Date pattern must include a full calendar date");
      }
      LocalDateTime ldt = time != null ? LocalDateTime.of(date, time) : date.atStartOfDay();
      if (zone != null) {
        return ldt.atZone(zone);
      }
      return ldt.atZone(defaultZone);
    } catch (DateTimeException e) {
      throw new FunctionException(
          "Could not parse date '" + text + "' with pattern '" + pattern + "'");
    }
  }

  private static void validateYear(ZonedDateTime zdt) {
    int year = zdt.getYear();
    if (year < MIN_YEAR || year > MAX_YEAR) {
      throw new FunctionException("Year " + year + " is out of supported range (1-9999)");
    }
  }

  private static String formatOutput(ZonedDateTime zdt, boolean explicitTz, ZoneId zone) {
    if (explicitTz) {
      return ISO_OFFSET_MILLIS.format(zdt.withZoneSameInstant(zone));
    }
    return ISO_UTC_MILLIS.format(zdt.withZoneSameInstant(ZoneOffset.UTC));
  }
}
