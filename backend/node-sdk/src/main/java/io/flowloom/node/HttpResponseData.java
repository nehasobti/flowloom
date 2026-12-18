package io.flowloom.node;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

public record HttpResponseData(int status, Map<String, String> headers, byte[] body) {

  public HttpResponseData {
    Objects.requireNonNull(headers, "headers must not be null");
    Objects.requireNonNull(body, "body must not be null");
    Map<String, String> normalized = new LinkedHashMap<>();
    for (Map.Entry<String, String> entry : headers.entrySet()) {
      normalized.put(entry.getKey().toLowerCase(Locale.ROOT), entry.getValue());
    }
    headers = Collections.unmodifiableMap(normalized);
    body = body.clone();
  }

  @Override
  public byte[] body() {
    return body.clone();
  }
}
