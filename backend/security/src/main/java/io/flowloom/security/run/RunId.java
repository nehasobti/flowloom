package io.flowloom.security.run;

import java.util.Objects;
import java.util.UUID;

public record RunId(UUID value) {

  public RunId {
    Objects.requireNonNull(value, "value must not be null");
  }
}
