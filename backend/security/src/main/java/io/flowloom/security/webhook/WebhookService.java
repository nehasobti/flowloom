package io.flowloom.security.webhook;

import io.flowloom.engine.graph.GraphError;
import io.flowloom.engine.graph.GraphValidator;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.run.RunRepository;
import io.flowloom.security.run.StartedRun;
import io.flowloom.security.token.OpaqueToken;
import io.flowloom.security.token.TokenHash;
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
import java.security.SecureRandom;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

public final class WebhookService {

  private final WorkspaceRepository workspaceRepository;
  private final WorkflowRepository workflowRepository;
  private final WebhookRepository webhookRepository;
  private final RunRepository runRepository;
  private final GraphValidator graphValidator;
  private final SecureRandom secureRandom;

  public WebhookService(
      WorkspaceRepository workspaceRepository,
      WorkflowRepository workflowRepository,
      WebhookRepository webhookRepository,
      RunRepository runRepository,
      GraphValidator graphValidator,
      SecureRandom secureRandom) {
    this.workspaceRepository =
        Objects.requireNonNull(workspaceRepository, "workspaceRepository must not be null");
    this.workflowRepository =
        Objects.requireNonNull(workflowRepository, "workflowRepository must not be null");
    this.webhookRepository =
        Objects.requireNonNull(webhookRepository, "webhookRepository must not be null");
    this.runRepository = Objects.requireNonNull(runRepository, "runRepository must not be null");
    this.graphValidator = Objects.requireNonNull(graphValidator, "graphValidator must not be null");
    this.secureRandom = Objects.requireNonNull(secureRandom, "secureRandom must not be null");
  }

  public CreatedWebhookEndpoint createOrRotate(
      UserId userId, WorkspaceId workspaceId, WorkflowId workflowId, String rawNodeId) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");

    requirePermission(userId, workspaceId, Permission.WORKFLOW_EDIT);
    Workflow workflow =
        workflowRepository
            .find(workspaceId, workflowId)
            .orElseThrow(WorkflowNotFoundException::new);

    NodeId nodeId = parseNodeIdOrInvalid(rawNodeId);
    Node node =
        workflow
            .graph()
            .node(nodeId)
            .orElseThrow(
                () -> new InvalidWebhookNodeException("Node does not exist in workflow draft"));
    if (node.type() != NodeType.WEBHOOK_TRIGGER) {
      throw new InvalidWebhookNodeException("Node must be of type webhookTrigger");
    }

    OpaqueToken token = OpaqueToken.generate(secureRandom);
    TokenHash hash = TokenHash.sha256(token);
    webhookRepository.upsert(workflowId, nodeId, hash, userId);
    return new CreatedWebhookEndpoint(nodeId, token);
  }

  public void delete(
      UserId userId, WorkspaceId workspaceId, WorkflowId workflowId, String rawNodeId) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");

    requirePermission(userId, workspaceId, Permission.WORKFLOW_EDIT);
    workflowRepository.find(workspaceId, workflowId).orElseThrow(WorkflowNotFoundException::new);
    NodeId nodeId;
    try {
      nodeId = new NodeId(rawNodeId);
    } catch (RuntimeException ex) {
      return;
    }
    webhookRepository.delete(workflowId, nodeId);
  }

  public List<WebhookEndpointSummary> list(
      UserId userId, WorkspaceId workspaceId, WorkflowId workflowId) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");

    requirePermission(userId, workspaceId, Permission.WORKFLOW_VIEW);
    workflowRepository.find(workspaceId, workflowId).orElseThrow(WorkflowNotFoundException::new);
    return webhookRepository.listByWorkflow(workflowId);
  }

  public StartedRun trigger(String rawToken, Map<String, Object> webhookPayload) {
    Objects.requireNonNull(webhookPayload, "webhookPayload must not be null");

    OpaqueToken token;
    try {
      token = OpaqueToken.parse(rawToken);
    } catch (IllegalArgumentException e) {
      throw new WebhookNotFoundException();
    }
    TokenHash hash = TokenHash.sha256(token);
    WebhookTarget target =
        webhookRepository.findByTokenHash(hash).orElseThrow(WebhookNotFoundException::new);

    if (target.publishedVersionId() == null || target.publishedGraph() == null) {
      throw new WebhookWorkflowNotPublishedException("Workflow has not been published");
    }

    WorkflowGraph graph = target.publishedGraph();
    Optional<Node> triggerNode = graph.node(target.nodeId());
    if (triggerNode.isEmpty() || triggerNode.get().type() != NodeType.WEBHOOK_TRIGGER) {
      throw new WebhookWorkflowNotPublishedException(
          "Webhook step is not in the published version");
    }

    List<GraphError> errors = WorkflowValidation.validate(graphValidator, graph);
    if (!errors.isEmpty()) {
      throw new WebhookWorkflowInvalidException(errors);
    }

    return runRepository.startLiveWebhookRun(
        target.workspaceId(),
        target.workflowId(),
        target.publishedVersionId(),
        graph,
        target.nodeId(),
        webhookPayload,
        target.createdBy());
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

  private static NodeId parseNodeIdOrInvalid(String rawNodeId) {
    if (rawNodeId == null) {
      throw new InvalidWebhookNodeException("nodeId is required");
    }
    try {
      return new NodeId(rawNodeId);
    } catch (IllegalArgumentException ex) {
      throw new InvalidWebhookNodeException("Invalid nodeId");
    }
  }
}
