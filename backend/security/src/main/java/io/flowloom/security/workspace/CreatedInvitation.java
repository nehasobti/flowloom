package io.flowloom.security.workspace;

import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.token.OpaqueToken;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

public record CreatedInvitation(
    UUID id, EmailAddress email, Role role, Instant expiresAt, OpaqueToken token) {

  public CreatedInvitation {
    Objects.requireNonNull(id, "id must not be null");
    Objects.requireNonNull(email, "email must not be null");
    Objects.requireNonNull(role, "role must not be null");
    Objects.requireNonNull(expiresAt, "expiresAt must not be null");
    Objects.requireNonNull(token, "token must not be null");
  }

  @Override
  public String toString() {
    return "CreatedInvitation[id="
        + id
        + ", email="
        + email
        + ", role="
        + role
        + ", expiresAt="
        + expiresAt
        + ", token=<redacted>]";
  }
}
