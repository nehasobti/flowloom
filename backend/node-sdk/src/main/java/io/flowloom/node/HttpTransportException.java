package io.flowloom.node;

import java.util.Objects;

public final class HttpTransportException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  public enum Kind {
    BLOCKED_ADDRESS,
    TIMEOUT,
    CONNECT_FAILED,
    RESPONSE_TOO_LARGE,
    TOO_MANY_REDIRECTS,
    INVALID_URL
  }

  private final Kind kind;

  public HttpTransportException(Kind kind, String message) {
    super(Objects.requireNonNull(message, "message must not be null"));
    this.kind = Objects.requireNonNull(kind, "kind must not be null");
  }

  public HttpTransportException(Kind kind, String message, Throwable cause) {
    super(Objects.requireNonNull(message, "message must not be null"), cause);
    this.kind = Objects.requireNonNull(kind, "kind must not be null");
  }

  public Kind kind() {
    return kind;
  }
}
