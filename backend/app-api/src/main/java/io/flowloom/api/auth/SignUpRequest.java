package io.flowloom.api.auth;

public record SignUpRequest(String email, String password, String displayName) {

  @Override
  public String toString() {
    return "SignUpRequest[email="
        + email
        + ", displayName="
        + displayName
        + ", password=<redacted>]";
  }
}
