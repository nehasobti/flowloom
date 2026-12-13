package io.flowloom.security.identity;

import java.time.Instant;
import java.util.Objects;

public record User(UserId id, EmailAddress email, String displayName, Instant createdAt) {

  public User {
    Objects.requireNonNull(id, "id must not be null");
    Objects.requireNonNull(email, "email must not be null");
    Objects.requireNonNull(displayName, "displayName must not be null");
    Objects.requireNonNull(createdAt, "createdAt must not be null");
  }
}
