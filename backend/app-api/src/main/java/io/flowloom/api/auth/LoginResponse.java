package io.flowloom.api.auth;

import java.time.Instant;

public record LoginResponse(String accessToken, String tokenType, Instant expiresAt) {

  @Override
  public String toString() {
    return "LoginResponse[accessToken=<redacted>, tokenType="
        + tokenType
        + ", expiresAt="
        + expiresAt
        + "]";
  }
}
