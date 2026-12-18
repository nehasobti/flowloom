package io.flowloom.security.webhook;

import io.flowloom.engine.graph.NodeId;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workspace.WorkspaceId;
import java.util.Objects;

public record WebhookTarget(
    WorkspaceId workspaceId, WorkflowId workflowId, NodeId nodeId, UserId createdBy) {

  public WebhookTarget {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(nodeId, "nodeId must not be null");
    Objects.requireNonNull(createdBy, "createdBy must not be null");
  }
}
