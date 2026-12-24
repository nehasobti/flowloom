package io.flowloom.expression.functions;

import io.flowloom.expression.ExpressionFunction;
import io.flowloom.expression.FunctionCategory;
import io.flowloom.expression.FunctionRegistry;
import io.flowloom.expression.FunctionSignature;
import io.flowloom.expression.ParamSpec;
import io.flowloom.expression.ValueType;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/** Renders {@code docs/expression-functions.md} deterministically from {@link FunctionRegistry}. */
public final class FunctionDocsGenerator {

  private FunctionDocsGenerator() {}

  public static String renderMarkdown(FunctionRegistry registry) {
    Objects.requireNonNull(registry, "registry must not be null");
    StringBuilder sb = new StringBuilder();
    sb.append("# Flowloom Expression Functions\n\n");
    sb.append(
        "This file is generated from `StandardFunctions.registry()`. " + "Do not edit by hand.\n");

    List<ExpressionFunction> all = new ArrayList<>(registry.asMap().values());
    for (FunctionCategory category : FunctionCategory.values()) {
      List<FunctionSignature> inCat =
          all.stream()
              .map(ExpressionFunction::signature)
              .filter(s -> s.category() == category)
              .toList();
      if (inCat.isEmpty()) {
        continue;
      }
      sb.append("\n## ").append(categoryHeading(category)).append("\n\n");
      for (FunctionSignature sig : inCat) {
        sb.append("### `").append(formatSignatureLine(sig)).append("`\n\n");
        sb.append(sig.description()).append("\n\n");
        sb.append("Example: `")
            .append(sig.example())
            .append("` -> `")
            .append(sig.exampleResult())
            .append("`\n\n");
      }
    }
    return sb.toString();
  }

  private static String categoryHeading(FunctionCategory category) {
    return switch (category) {
      case STRING -> "String";
      case NUMBER -> "Number";
      case DATE -> "Date";
      case ARRAY -> "Array";
      case OBJECT -> "Object";
      case JSON -> "JSON";
      case UTIL -> "Utility";
    };
  }

  public static String formatSignatureLine(FunctionSignature sig) {
    String params =
        sig.params().stream()
            .map(FunctionDocsGenerator::formatParam)
            .collect(Collectors.joining(", "));
    return sig.name() + "(" + params + ") -> " + formatTypes(sig.returns());
  }

  public static String formatParamType(ParamSpec p) {
    return p.lambdaParams() > 0 ? "lambda(" + p.lambdaParams() + ")" : formatTypes(p.types());
  }

  private static String formatParam(ParamSpec p) {
    String prefix = p.variadic() ? "..." : "";
    String suffix = (p.optional() && !p.variadic()) ? "?" : "";
    return prefix + p.name() + suffix + ": " + formatParamType(p);
  }

  private static String formatTypes(Set<ValueType> types) {
    return types.stream()
        .sorted(Comparator.comparingInt(Enum::ordinal))
        .map(t -> t.name().toLowerCase(Locale.ROOT))
        .collect(Collectors.joining(" | "));
  }
}
