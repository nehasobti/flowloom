package io.flowloom.security.workspace;

public final class InvitationForbiddenException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public InvitationForbiddenException() {
    super("Forbidden");
  }
}
