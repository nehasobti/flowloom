package io.flowloom.api.auth;

public record RefreshTokenRequest(String refreshToken) {

  @Override
  public String toString() {
    return "RefreshTokenRequest[refreshToken=<redacted>]";
  }
}
