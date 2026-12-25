package io.flowloom.security.run;

import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workspace.WorkspaceId;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

public interface RunRepository {

  StartedRun startManualRun(
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      WorkflowGraph graph,
      Map<String, Object> triggerPayload,
      UserId createdBy);

  StartedRun startWebhookRun(
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      WorkflowGraph graph,
      NodeId triggerNodeId,
      Map<String, Object> triggerPayload,
      UserId createdBy);

  StartedRun startLiveWebhookRun(
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      UUID workflowVersionId,
      WorkflowGraph graph,
      NodeId triggerNodeId,
      Map<String, Object> triggerPayload,
      UserId createdBy);

  StartedRun startStepTest(
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      WorkflowGraph graph,
      NodeId targetNodeId,
      Map<String, Object> input,
      RunId sourceRunId,
      UserId createdBy);

  boolean existsNormalRun(WorkspaceId workspaceId, WorkflowId workflowId, RunId runId);

  List<WorkflowRunSummary> listByWorkflow(
      WorkspaceId workspaceId, WorkflowId workflowId, int limit);

  Optional<WorkflowRunDetail> findRun(WorkspaceId workspaceId, WorkflowId workflowId, RunId runId);
}
