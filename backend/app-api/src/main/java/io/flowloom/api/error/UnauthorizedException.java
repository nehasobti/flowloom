package io.flowloom.api.error;

public final class UnauthorizedException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public UnauthorizedException() {
    super("Unauthorized");
  }
}
