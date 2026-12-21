package io.flowloom.expression.template;

import io.flowloom.expression.EvalResult;
import io.flowloom.expression.EvaluationContext;
import io.flowloom.expression.EvaluationError;
import io.flowloom.expression.EvaluationLimits;
import io.flowloom.expression.Evaluator;
import io.flowloom.expression.ExpressionError;
import io.flowloom.expression.ParseResult;
import io.flowloom.expression.Segment;
import io.flowloom.expression.Span;
import io.flowloom.expression.Template;
import io.flowloom.expression.TemplateParser;
import io.flowloom.expression.functions.StandardFunctions;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

/**
 * Pure, stateless resolver for {@code {{ ... }}} expression templates shared by worker execution
 * and editor preview. Never touches external state and never includes runtime data values in error
 * messages.
 */
public final class TemplateResolver {

  private static final int MAX_EXPRESSION_SNIPPET_LENGTH = 80;

  private TemplateResolver() {}

  public sealed interface TreeResult {
    record Ok(Map<String, Object> parameters) implements TreeResult {
      public Ok {
        Objects.requireNonNull(parameters, "parameters must not be null");
        parameters = Collections.unmodifiableMap(new LinkedHashMap<>(parameters));
      }
    }

    record Error(String fieldPath, String message) implements TreeResult {
      public Error {
        Objects.requireNonNull(fieldPath, "fieldPath must not be null");
        Objects.requireNonNull(message, "message must not be null");
      }
    }
  }

  public sealed interface ValueResult {
    record Ok(Object value) implements ValueResult {}

    record Error(String message) implements ValueResult {
      public Error {
        Objects.requireNonNull(message, "message must not be null");
      }
    }
  }

  public static EvaluationContext buildContext(
      Map<String, Object> input,
      Map<String, Map<String, Object>> nodeOutputs,
      Map<String, Object> triggerOutput,
      UUID runId,
      Instant runStartedAt,
      Clock clock) {
    Objects.requireNonNull(input, "input must not be null");
    Objects.requireNonNull(nodeOutputs, "nodeOutputs must not be null");
    Objects.requireNonNull(triggerOutput, "triggerOutput must not be null");
    Objects.requireNonNull(runId, "runId must not be null");
    Objects.requireNonNull(runStartedAt, "runStartedAt must not be null");
    Objects.requireNonNull(clock, "clock must not be null");

    Map<String, Object> nodeRoot = new LinkedHashMap<>();
    for (Map.Entry<String, Map<String, Object>> entry : nodeOutputs.entrySet()) {
      nodeRoot.put(entry.getKey(), Map.of("json", entry.getValue()));
    }

    Map<String, Object> runRoot = new LinkedHashMap<>();
    runRoot.put("id", runId.toString());
    runRoot.put("startedAt", runStartedAt.toString());

    return EvaluationContext.builder()
        .json(input)
        .node(Collections.unmodifiableMap(nodeRoot))
        .trigger(triggerOutput)
        .run(Collections.unmodifiableMap(runRoot))
        .env(Map.of())
        .vars(Map.of())
        .functions(StandardFunctions.registry())
        .limits(EvaluationLimits.DEFAULT)
        .clock(clock)
        .build();
  }

  public static TreeResult resolveTree(Map<String, Object> params, EvaluationContext context) {
    Objects.requireNonNull(params, "params must not be null");
    Objects.requireNonNull(context, "context must not be null");
    try {
      Map<String, Object> resolved = resolveMap(params, "", context);
      return new TreeResult.Ok(resolved);
    } catch (ResolutionAbortException ex) {
      return new TreeResult.Error(ex.fieldPath, ex.getMessage());
    }
  }

  public static ValueResult resolveTemplate(String text, EvaluationContext context) {
    return resolveTemplate(text, null, context);
  }

  public static ValueResult resolveTemplate(
      String text, String fieldPath, EvaluationContext context) {
    Objects.requireNonNull(text, "text must not be null");
    Objects.requireNonNull(context, "context must not be null");
    if (!text.contains("{{")) {
      return new ValueResult.Ok(text);
    }

    ParseResult<Template> parsed = TemplateParser.parse(text);
    if (!parsed.isOk()) {
      ExpressionError error = parsed.errors().getFirst();
      String snippet = extractParseSnippet(text, error.span());
      return new ValueResult.Error(formatError(fieldPath, error.message(), error.span(), snippet));
    }

    Template template = parsed.value();
    EvalResult evaluated = Evaluator.render(template, context);
    if (!evaluated.isOk()) {
      EvaluationError error = evaluated.error();
      String snippet = extractEvalSnippet(template, error.span());
      return new ValueResult.Error(formatError(fieldPath, error.message(), error.span(), snippet));
    }

    return new ValueResult.Ok(evaluated.value());
  }

  private static Map<String, Object> resolveMap(
      Map<?, ?> map, String basePath, EvaluationContext context) {
    Map<String, Object> out = new LinkedHashMap<>(map.size());
    for (Map.Entry<?, ?> entry : map.entrySet()) {
      String key = String.valueOf(entry.getKey());
      String childPath = basePath.isEmpty() ? key : basePath + "." + key;
      out.put(key, resolveValue(entry.getValue(), childPath, context));
    }
    return Collections.unmodifiableMap(out);
  }

  private static List<Object> resolveList(
      List<?> list, String basePath, EvaluationContext context) {
    List<Object> out = new ArrayList<>(list.size());
    for (int i = 0; i < list.size(); i++) {
      String childPath = basePath + "[" + i + "]";
      out.add(resolveValue(list.get(i), childPath, context));
    }
    return Collections.unmodifiableList(out);
  }

  private static Object resolveValue(Object value, String fieldPath, EvaluationContext context) {
    if (value instanceof String str) {
      return switch (resolveTemplate(str, fieldPath, context)) {
        case ValueResult.Ok(Object resolved) -> resolved;
        case ValueResult.Error(String message) ->
            throw new ResolutionAbortException(fieldPath, message);
      };
    }
    if (value instanceof Map<?, ?> nestedMap) {
      return resolveMap(nestedMap, fieldPath, context);
    }
    if (value instanceof List<?> nestedList) {
      return resolveList(nestedList, fieldPath, context);
    }
    return value;
  }

  private static String formatError(
      String fieldPath, String plainError, Span span, String expressionSnippet) {
    String location = span != null ? " (at position " + span.start() + ")" : "";
    String prefix = (fieldPath == null || fieldPath.isEmpty()) ? "" : fieldPath + ": ";
    return prefix + plainError + location + " in {{ " + expressionSnippet + " }}";
  }

  private static String extractParseSnippet(String templateText, Span span) {
    int anchor = Math.max(0, Math.min(span.start(), templateText.length()));
    int openIdx = templateText.lastIndexOf("{{", anchor);
    if (openIdx < 0) {
      openIdx = templateText.indexOf("{{");
    }
    if (openIdx < 0) {
      return truncateSnippet(templateText.trim());
    }
    int exprStart = openIdx + 2;
    int closeIdx = templateText.indexOf("}}", exprStart);
    String raw =
        closeIdx >= 0
            ? templateText.substring(exprStart, closeIdx)
            : templateText.substring(exprStart);
    return truncateSnippet(raw.trim());
  }

  private static String extractEvalSnippet(Template template, Span span) {
    Segment.ExpressionSegment fallback = null;
    for (Segment segment : template.segments()) {
      if (segment instanceof Segment.ExpressionSegment es) {
        if (fallback == null) {
          fallback = es;
        }
        if (span.start() >= es.span().start() && span.end() <= es.span().end()) {
          return truncateSnippet(es.source().trim());
        }
      }
    }
    return fallback != null ? truncateSnippet(fallback.source().trim()) : "";
  }

  private static String truncateSnippet(String snippet) {
    if (snippet.length() <= MAX_EXPRESSION_SNIPPET_LENGTH) {
      return snippet;
    }
    return snippet.substring(0, MAX_EXPRESSION_SNIPPET_LENGTH) + "...";
  }

  private static final class ResolutionAbortException extends RuntimeException {
    private static final long serialVersionUID = 1L;
    private final String fieldPath;

    private ResolutionAbortException(String fieldPath, String message) {
      super(message);
      this.fieldPath = fieldPath;
    }
  }
}
