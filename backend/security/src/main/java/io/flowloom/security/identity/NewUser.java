package io.flowloom.security.identity;

import java.util.Objects;

public record NewUser(EmailAddress email, String passwordHash, String displayName) {

  public NewUser {
    Objects.requireNonNull(email, "email must not be null");
    Objects.requireNonNull(passwordHash, "passwordHash must not be null");
    Objects.requireNonNull(displayName, "displayName must not be null");
  }

  @Override
  public String toString() {
    return "NewUser[email=" + email + ", displayName=" + displayName + ", passwordHash=<redacted>]";
  }
}
