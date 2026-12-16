package io.flowloom.security.workspace;

import java.util.Objects;
import java.util.UUID;

public record WorkspaceId(UUID value) {

  public WorkspaceId {
    Objects.requireNonNull(value, "WorkspaceId must not be null");
  }

  @Override
  public String toString() {
    return value.toString();
  }
}
