package io.flowloom.security.run;

import io.flowloom.engine.graph.GraphError;
import io.flowloom.engine.graph.GraphValidator;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.engine.run.RunPlanner;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workflow.Workflow;
import io.flowloom.security.workflow.WorkflowForbiddenException;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workflow.WorkflowNotFoundException;
import io.flowloom.security.workflow.WorkflowRepository;
import io.flowloom.security.workflow.WorkflowValidation;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.Permission;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceNotFoundException;
import io.flowloom.security.workspace.WorkspacePolicy;
import io.flowloom.security.workspace.WorkspaceRepository;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

public final class RunService {

  public static final int MAX_LIST_LIMIT = 50;

  private final WorkspaceRepository workspaceRepository;
  private final WorkflowRepository workflowRepository;
  private final RunRepository runRepository;
  private final GraphValidator graphValidator;

  public RunService(
      WorkspaceRepository workspaceRepository,
      WorkflowRepository workflowRepository,
      RunRepository runRepository,
      GraphValidator graphValidator) {
    this.workspaceRepository =
        Objects.requireNonNull(workspaceRepository, "workspaceRepository must not be null");
    this.workflowRepository =
        Objects.requireNonNull(workflowRepository, "workflowRepository must not be null");
    this.runRepository = Objects.requireNonNull(runRepository, "runRepository must not be null");
    this.graphValidator = Objects.requireNonNull(graphValidator, "graphValidator must not be null");
  }

  public StartedRun startManualRun(
      UserId userId, WorkspaceId workspaceId, WorkflowId workflowId, Map<String, Object> payload) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(payload, "payload must not be null");

    requirePermission(userId, workspaceId, Permission.WORKFLOW_EDIT);
    Workflow workflow =
        workflowRepository
            .find(workspaceId, workflowId)
            .orElseThrow(WorkflowNotFoundException::new);

    WorkflowGraph graph = workflow.graph();
    List<GraphError> errors = WorkflowValidation.validate(graphValidator, graph);
    if (!errors.isEmpty()) {
      throw new RunInvalidWorkflowException(errors);
    }

    if (!RunPlanner.startNodes(graph).isEmpty()) {
      return runRepository.startManualRun(workspaceId, workflowId, graph, payload, userId);
    }

    Optional<Node> webhookTrigger =
        graph.nodes().stream().filter(n -> n.type() == NodeType.WEBHOOK_TRIGGER).findFirst();
    if (webhookTrigger.isPresent()) {
      Map<String, Object> wrappedPayload = new LinkedHashMap<>();
      wrappedPayload.put("body", payload);
      wrappedPayload.put("query", Map.of());
      wrappedPayload.put("headers", Map.of());
      return runRepository.startWebhookRun(
          workspaceId, workflowId, graph, webhookTrigger.get().id(), wrappedPayload, userId);
    }

    throw new NoManualTriggerException();
  }

  public StartedRun startStepTest(
      UserId userId,
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      NodeId nodeId,
      Map<String, Object> input,
      RunId sourceRunId) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(nodeId, "nodeId must not be null");
    Objects.requireNonNull(input, "input must not be null");

    requirePermission(userId, workspaceId, Permission.WORKFLOW_EDIT);
    Workflow workflow =
        workflowRepository
            .find(workspaceId, workflowId)
            .orElseThrow(WorkflowNotFoundException::new);

    WorkflowGraph graph = workflow.graph();
    Node target = graph.node(nodeId).orElseThrow(StepNotFoundException::new);
    if (target.type().isTrigger()) {
      throw new TriggerStepNotTestableException();
    }

    if (sourceRunId != null
        && !runRepository.existsNormalRun(workspaceId, workflowId, sourceRunId)) {
      throw new RunNotFoundException();
    }

    List<GraphError> errors = WorkflowValidation.validateStep(graph, target);
    if (!errors.isEmpty()) {
      throw new RunInvalidWorkflowException(errors);
    }

    return runRepository.startStepTest(
        workspaceId, workflowId, graph, target.id(), input, sourceRunId, userId);
  }

  public List<WorkflowRunSummary> listRuns(
      UserId userId, WorkspaceId workspaceId, WorkflowId workflowId) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");

    requirePermission(userId, workspaceId, Permission.WORKFLOW_VIEW);
    workflowRepository.find(workspaceId, workflowId).orElseThrow(WorkflowNotFoundException::new);
    return runRepository.listByWorkflow(workspaceId, workflowId, MAX_LIST_LIMIT);
  }

  public WorkflowRunDetail getRun(
      UserId userId, WorkspaceId workspaceId, WorkflowId workflowId, RunId runId) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(runId, "runId must not be null");

    requirePermission(userId, workspaceId, Permission.WORKFLOW_VIEW);
    return runRepository
        .findRun(workspaceId, workflowId, runId)
        .orElseThrow(RunNotFoundException::new);
  }

  private void requirePermission(UserId userId, WorkspaceId workspaceId, Permission permission) {
    Membership membership =
        workspaceRepository
            .findMembership(workspaceId, userId)
            .orElseThrow(WorkspaceNotFoundException::new);
    if (!WorkspacePolicy.allows(membership.role(), permission)) {
      throw new WorkflowForbiddenException();
    }
  }
}
