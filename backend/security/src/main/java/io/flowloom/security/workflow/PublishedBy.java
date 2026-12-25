package io.flowloom.security.workflow;

import io.flowloom.security.identity.UserId;
import java.util.Objects;

public record PublishedBy(UserId id, String displayName) {

  public PublishedBy {
    Objects.requireNonNull(id, "id must not be null");
    Objects.requireNonNull(displayName, "displayName must not be null");
  }
}
