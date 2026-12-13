package io.flowloom.security.identity;

public final class EmailAlreadyRegisteredException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public EmailAlreadyRegisteredException() {
    super("Email address is already registered");
  }
}
