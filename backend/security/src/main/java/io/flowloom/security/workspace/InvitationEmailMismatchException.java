package io.flowloom.security.workspace;

public final class InvitationEmailMismatchException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public InvitationEmailMismatchException() {
    super("Invitation is for a different email address");
  }
}
