package io.flowloom.api.auth;

import java.time.Instant;

public record LoginResponse(
    String accessToken,
    String tokenType,
    Instant expiresAt,
    String refreshToken,
    Instant refreshTokenExpiresAt) {

  @Override
  public String toString() {
    return "LoginResponse[accessToken=<redacted>, tokenType="
        + tokenType
        + ", expiresAt="
        + expiresAt
        + ", refreshToken=<redacted>, refreshTokenExpiresAt="
        + refreshTokenExpiresAt
        + "]";
  }
}
