package io.flowloom.security.workflow;

import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.security.workspace.WorkspaceId;
import java.util.List;
import java.util.Optional;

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
}
