package io.flowloom.persistence.run;

import io.flowloom.engine.graph.NodeId;
import java.util.Objects;
import java.util.UUID;

public record ClaimedJob(
    UUID jobId,
    UUID runId,
    UUID nodeExecutionId,
    NodeId nodeId,
    int attempt,
    int maxAttempts,
    String workerId) {

  public ClaimedJob {
    Objects.requireNonNull(jobId, "jobId must not be null");
    Objects.requireNonNull(runId, "runId must not be null");
    Objects.requireNonNull(nodeExecutionId, "nodeExecutionId must not be null");
    Objects.requireNonNull(nodeId, "nodeId must not be null");
    Objects.requireNonNull(workerId, "workerId must not be null");
  }
}
