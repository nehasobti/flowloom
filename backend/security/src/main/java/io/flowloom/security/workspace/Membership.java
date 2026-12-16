package io.flowloom.security.workspace;

import java.util.Objects;

public record Membership(Workspace workspace, Role role) {

  public Membership {
    Objects.requireNonNull(workspace, "workspace must not be null");
    Objects.requireNonNull(role, "role must not be null");
  }
}
