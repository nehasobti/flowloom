package io.flowloom.security.workspace;

import java.util.Objects;

public final class WorkspacePolicy {

  private WorkspacePolicy() {}

  public static boolean allows(Role role, Permission permission) {
    Objects.requireNonNull(role, "role must not be null");
    Objects.requireNonNull(permission, "permission must not be null");

    return switch (permission) {
      case WORKSPACE_VIEW ->
          switch (role) {
            case OWNER, ADMIN, EDITOR, VIEWER -> true;
          };
    };
  }
}
