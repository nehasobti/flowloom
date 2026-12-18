package io.flowloom.node;

import java.net.URI;
import java.time.Duration;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;

public record HttpRequestData(
    String method,
    URI uri,
    Map<String, String> headers,
    byte[] body,
    Duration timeout,
    boolean followRedirects) {

  public HttpRequestData {
    Objects.requireNonNull(method, "method must not be null");
    Objects.requireNonNull(uri, "uri must not be null");
    Objects.requireNonNull(headers, "headers must not be null");
    Objects.requireNonNull(timeout, "timeout must not be null");
    headers = Collections.unmodifiableMap(new LinkedHashMap<>(headers));
    body = body == null ? null : body.clone();
  }

  @Override
  public byte[] body() {
    return body == null ? null : body.clone();
  }
}
