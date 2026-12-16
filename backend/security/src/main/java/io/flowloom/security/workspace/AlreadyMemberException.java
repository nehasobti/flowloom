package io.flowloom.security.workspace;

public final class AlreadyMemberException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public AlreadyMemberException() {
    super("Already a member");
  }
}
