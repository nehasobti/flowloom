package io.flowloom.worker;

import io.flowloom.expression.EvaluationContext;
import io.flowloom.expression.template.TemplateResolver;
import io.flowloom.persistence.run.LoadedJobContext;
import java.time.Clock;
import java.time.Instant;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

/**
 * Worker adapter around {@link TemplateResolver} for resolving a node's parameter tree before
 * execution.
 */
public final class ParameterResolver {

  private ParameterResolver() {}

  public sealed interface Result {
    record Ok(Map<String, Object> parameters) implements Result {
      public Ok {
        Objects.requireNonNull(parameters, "parameters must not be null");
        parameters = Collections.unmodifiableMap(new LinkedHashMap<>(parameters));
      }
    }

    record Error(String fieldPath, String message) implements Result {
      public Error {
        Objects.requireNonNull(fieldPath, "fieldPath must not be null");
        Objects.requireNonNull(message, "message must not be null");
      }
    }
  }

  public static EvaluationContext buildContext(LoadedJobContext loaded) {
    Objects.requireNonNull(loaded, "loaded must not be null");
    return buildContext(
        loaded.input(),
        loaded.nodeOutputs(),
        loaded.triggerOutput(),
        loaded.runId(),
        loaded.runStartedAt(),
        Clock.systemUTC());
  }

  public static EvaluationContext buildContext(
      Map<String, Object> input,
      Map<String, Map<String, Object>> nodeOutputs,
      Map<String, Object> triggerOutput,
      UUID runId,
      Instant runStartedAt,
      Clock clock) {
    return TemplateResolver.buildContext(
        input, nodeOutputs, triggerOutput, runId, runStartedAt, clock);
  }

  public static Result resolve(Map<String, Object> params, EvaluationContext context) {
    return switch (TemplateResolver.resolveTree(params, context)) {
      case TemplateResolver.TreeResult.Ok(Map<String, Object> resolved) -> new Result.Ok(resolved);
      case TemplateResolver.TreeResult.Error(String fieldPath, String message) ->
          new Result.Error(fieldPath, message);
    };
  }
}
