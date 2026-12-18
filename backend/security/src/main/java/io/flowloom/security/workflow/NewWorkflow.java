package io.flowloom.security.workflow;

import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workspace.WorkspaceId;
import java.util.Objects;

public record NewWorkflow(
    WorkspaceId workspaceId, String name, WorkflowGraph graph, UserId createdBy) {

  public NewWorkflow {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(name, "name must not be null");
    Objects.requireNonNull(graph, "graph must not be null");
    Objects.requireNonNull(createdBy, "createdBy must not be null");
  }
}
