package io.flowloom.security.workflow;

import io.flowloom.engine.graph.GraphError;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workspace.WorkspaceId;
import java.util.List;
import java.util.Optional;
import java.util.function.Function;

public interface WorkflowRepository {

  Workflow create(NewWorkflow newWorkflow);

  List<WorkflowSummary> listByWorkspace(WorkspaceId workspaceId);

  Optional<Workflow> find(WorkspaceId workspaceId, WorkflowId workflowId);

  SaveWorkflowResult saveDraft(
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      String name,
      WorkflowGraph graph,
      long expectedRevision);

  PublishWorkflowResult publish(
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      long expectedRevision,
      String message,
      UserId publishedBy,
      Function<WorkflowGraph, List<GraphError>> validator);

  Optional<WorkflowVersionList> listVersions(
      WorkspaceId workspaceId, WorkflowId workflowId, int limit, Integer before);

  Optional<WorkflowVersionDetail> findVersion(
      WorkspaceId workspaceId, WorkflowId workflowId, int versionNumber);
}
