package io.flowloom.security.session;

import io.flowloom.security.identity.UserId;
import io.flowloom.security.token.TokenHash;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

public record NewRefreshToken(
    UserId userId, UUID familyId, TokenHash tokenHash, Instant expiresAt) {

  public NewRefreshToken {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(familyId, "familyId must not be null");
    Objects.requireNonNull(tokenHash, "tokenHash must not be null");
    Objects.requireNonNull(expiresAt, "expiresAt must not be null");
  }
}
