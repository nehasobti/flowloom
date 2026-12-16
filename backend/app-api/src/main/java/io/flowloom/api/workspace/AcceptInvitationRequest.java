package io.flowloom.api.workspace;

public record AcceptInvitationRequest(String token) {

  @Override
  public String toString() {
    return "AcceptInvitationRequest[token=<redacted>]";
  }
}
