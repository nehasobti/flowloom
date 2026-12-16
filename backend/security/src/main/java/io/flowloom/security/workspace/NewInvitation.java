package io.flowloom.security.workspace;

import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.token.TokenHash;
import java.time.Instant;
import java.util.Objects;

public record NewInvitation(
    WorkspaceId workspaceId,
    EmailAddress email,
    Role role,
    TokenHash tokenHash,
    UserId invitedBy,
    Instant expiresAt) {

  public NewInvitation {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(email, "email must not be null");
    Objects.requireNonNull(role, "role must not be null");
    Objects.requireNonNull(tokenHash, "tokenHash must not be null");
    Objects.requireNonNull(invitedBy, "invitedBy must not be null");
    Objects.requireNonNull(expiresAt, "expiresAt must not be null");
  }
}
