package io.flowloom.security.session;

import io.flowloom.security.identity.AccessToken;
import io.flowloom.security.token.OpaqueToken;
import java.time.Instant;
import java.util.Objects;

public record TokenPair(
    AccessToken accessToken, OpaqueToken refreshToken, Instant refreshTokenExpiresAt) {

  public TokenPair {
    Objects.requireNonNull(accessToken, "accessToken must not be null");
    Objects.requireNonNull(refreshToken, "refreshToken must not be null");
    Objects.requireNonNull(refreshTokenExpiresAt, "refreshTokenExpiresAt must not be null");
  }

  @Override
  public String toString() {
    return "TokenPair[accessToken=<redacted>, refreshToken=<redacted>, refreshTokenExpiresAt="
        + refreshTokenExpiresAt
        + "]";
  }
}
