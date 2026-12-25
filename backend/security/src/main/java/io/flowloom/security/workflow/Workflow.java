package io.flowloom.security.workflow;

import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workspace.WorkspaceId;
import java.time.Instant;
import java.util.Objects;

public record Workflow(
    WorkflowId id,
    WorkspaceId workspaceId,
    String name,
    WorkflowGraph graph,
    long revision,
    UserId createdBy,
    Instant createdAt,
    Instant updatedAt,
    PublishedInfo published) {

  public Workflow(
      WorkflowId id,
      WorkspaceId workspaceId,
      String name,
      WorkflowGraph graph,
      long revision,
      UserId createdBy,
      Instant createdAt,
      Instant updatedAt) {
    this(id, workspaceId, name, graph, revision, createdBy, createdAt, updatedAt, null);
  }

  public Workflow {
    Objects.requireNonNull(id, "id must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(name, "name must not be null");
    Objects.requireNonNull(graph, "graph must not be null");
    Objects.requireNonNull(createdBy, "createdBy must not be null");
    Objects.requireNonNull(createdAt, "createdAt must not be null");
    Objects.requireNonNull(updatedAt, "updatedAt must not be null");
    if (revision <= 0) {
      throw new IllegalArgumentException("revision must be positive");
    }
  }
}
