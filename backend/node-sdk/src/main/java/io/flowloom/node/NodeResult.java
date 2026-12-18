package io.flowloom.node;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;

public sealed interface NodeResult permits NodeResult.Success, NodeResult.Failure {

  record Success(String outputPort, Map<String, Object> output) implements NodeResult {
    public Success {
      Objects.requireNonNull(outputPort, "outputPort must not be null");
      Objects.requireNonNull(output, "output must not be null");
      output = Collections.unmodifiableMap(new LinkedHashMap<>(output));
    }
  }

  record Failure(String code, String message, boolean retryable) implements NodeResult {
    public Failure {
      Objects.requireNonNull(code, "code must not be null");
      Objects.requireNonNull(message, "message must not be null");
    }
  }
}
