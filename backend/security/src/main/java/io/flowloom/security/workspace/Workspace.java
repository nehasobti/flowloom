package io.flowloom.security.workspace;

import java.time.Instant;
import java.util.Objects;

public record Workspace(WorkspaceId id, String name, WorkspaceSlug slug, Instant createdAt) {

  public Workspace {
    Objects.requireNonNull(id, "id must not be null");
    Objects.requireNonNull(name, "name must not be null");
    Objects.requireNonNull(slug, "slug must not be null");
    Objects.requireNonNull(createdAt, "createdAt must not be null");
  }
}
