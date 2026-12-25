package io.flowloom.security.webhook;

import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workspace.WorkspaceId;
import java.util.Objects;
import java.util.UUID;

public record WebhookTarget(
    WorkspaceId workspaceId,
    WorkflowId workflowId,
    NodeId nodeId,
    UserId createdBy,
    UUID publishedVersionId,
    WorkflowGraph publishedGraph) {

  public WebhookTarget(
      WorkspaceId workspaceId, WorkflowId workflowId, NodeId nodeId, UserId createdBy) {
    this(workspaceId, workflowId, nodeId, createdBy, null, null);
  }

  public WebhookTarget {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(nodeId, "nodeId must not be null");
    Objects.requireNonNull(createdBy, "createdBy must not be null");
  }
}
