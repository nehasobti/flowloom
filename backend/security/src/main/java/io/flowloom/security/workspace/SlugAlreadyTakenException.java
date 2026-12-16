package io.flowloom.security.workspace;

public final class SlugAlreadyTakenException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public SlugAlreadyTakenException() {
    super("Workspace slug is already taken");
  }
}
