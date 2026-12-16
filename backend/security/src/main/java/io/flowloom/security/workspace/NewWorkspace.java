package io.flowloom.security.workspace;

import java.util.Objects;

public record NewWorkspace(String name, WorkspaceSlug slug) {

  public NewWorkspace {
    Objects.requireNonNull(name, "name must not be null");
    Objects.requireNonNull(slug, "slug must not be null");
  }
}
