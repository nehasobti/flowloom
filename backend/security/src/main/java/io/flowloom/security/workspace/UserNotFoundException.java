package io.flowloom.security.workspace;

public final class UserNotFoundException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public UserNotFoundException() {
    super("User not found");
  }
}
