package io.flowloom.security.identity;

import java.util.Objects;
import java.util.UUID;

public record UserId(UUID value) {

  public UserId {
    Objects.requireNonNull(value, "UserId must not be null");
  }

  @Override
  public String toString() {
    return value.toString();
  }
}
