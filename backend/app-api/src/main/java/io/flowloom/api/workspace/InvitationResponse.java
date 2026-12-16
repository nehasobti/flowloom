package io.flowloom.api.workspace;

import java.time.Instant;
import java.util.UUID;

public record InvitationResponse(
    UUID id, String email, String role, Instant expiresAt, String token) {

  @Override
  public String toString() {
    return "InvitationResponse[id="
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
