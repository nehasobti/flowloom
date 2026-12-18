package io.flowloom.security.run;

import io.flowloom.engine.run.RunStatus;
import java.util.Objects;

public record StartedRun(RunId id, RunStatus status) {

  public StartedRun {
    Objects.requireNonNull(id, "id must not be null");
    Objects.requireNonNull(status, "status must not be null");
  }
}
