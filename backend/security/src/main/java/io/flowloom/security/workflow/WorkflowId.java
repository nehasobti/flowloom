package io.flowloom.security.workflow;

import java.util.Objects;
import java.util.UUID;

public record WorkflowId(UUID value) {

  public WorkflowId {
    Objects.requireNonNull(value, "value must not be null");
  }
}
