package io.flowloom.security.workspace;

public final class InvalidInvitationException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public InvalidInvitationException() {
    super("Invalid invitation");
  }
}
