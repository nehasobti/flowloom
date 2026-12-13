package io.flowloom.security.identity;

public record SignUpCommand(String email, String password, String displayName) {

  @Override
  public String toString() {
    return "SignUpCommand[email="
        + email
        + ", displayName="
        + displayName
        + ", password=<redacted>]";
  }
}
