package io.flowloom.security.run;

import io.flowloom.engine.run.RunStatus;
import io.flowloom.security.workflow.WorkflowId;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;

public record WorkflowRunDetail(
    RunId id,
    WorkflowId workflowId,
    RunStatus status,
    String triggerType,
    Integer versionNumber,
    Map<String, Object> payload,
    Instant createdAt,
    Instant startedAt,
    Instant finishedAt,
    String errorCode,
    String errorMessage,
    List<NodeExecutionRecord> nodes) {

  public WorkflowRunDetail {
    Objects.requireNonNull(id, "id must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(status, "status must not be null");
    Objects.requireNonNull(triggerType, "triggerType must not be null");
    Objects.requireNonNull(payload, "payload must not be null");
    Objects.requireNonNull(createdAt, "createdAt must not be null");
    Objects.requireNonNull(nodes, "nodes must not be null");
    nodes = List.copyOf(nodes);
  }
}
