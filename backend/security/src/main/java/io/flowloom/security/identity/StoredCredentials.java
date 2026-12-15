package io.flowloom.security.identity;

import java.util.Objects;

public record StoredCredentials(User user, String passwordHash) {

  public StoredCredentials {
    Objects.requireNonNull(user, "user must not be null");
  }

  @Override
  public String toString() {
    return "StoredCredentials[user=" + user + ", passwordHash=<redacted>]";
  }
}
