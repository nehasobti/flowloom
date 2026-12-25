package io.flowloom.security.workflow;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.GraphError;
import io.flowloom.engine.graph.GraphErrorCode;
import io.flowloom.engine.graph.GraphValidator;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.run.RunId;
import io.flowloom.security.run.RunInvalidWorkflowException;
import io.flowloom.security.run.RunRepository;
import io.flowloom.security.run.RunService;
import io.flowloom.security.run.StartedRun;
import io.flowloom.security.run.WorkflowRunDetail;
import io.flowloom.security.run.WorkflowRunSummary;
import io.flowloom.security.token.OpaqueToken;
import io.flowloom.security.token.TokenHash;
import io.flowloom.security.webhook.WebhookEndpointSummary;
import io.flowloom.security.webhook.WebhookRepository;
import io.flowloom.security.webhook.WebhookService;
import io.flowloom.security.webhook.WebhookTarget;
import io.flowloom.security.webhook.WebhookWorkflowInvalidException;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.NewWorkspace;
import io.flowloom.security.workspace.Role;
import io.flowloom.security.workspace.Workspace;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceRepository;
import io.flowloom.security.workspace.WorkspaceSlug;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import org.junit.jupiter.api.Test;

class NodeParameterValidatorTest {

  private final GraphValidator graphValidator = new GraphValidator();

  @Test
  void workflowValidationOrdersGraphThenParameterThenExpressionErrors() {
    Node trigger =
        new Node(new NodeId("t1"), NodeType.MANUAL_TRIGGER, "Start", Map.of(), new Position(0, 0));
    Node http =
        new Node(
            new NodeId("h1"),
            NodeType.HTTP_REQUEST,
            "Call API",
            Map.of(
                "method", "GET", "url", "http://my_host/items", "headers", Map.of("X", "{{ 1 +")),
            new Position(300, 0));
    // Unconnected http node triggers UNREACHABLE_NODE (graph), PARAMETER_INVALID (url),
    // and EXPRESSION_INVALID (headers.X).
    WorkflowGraph graph = new WorkflowGraph(List.of(trigger, http), List.of());

    List<GraphError> errors = WorkflowValidation.validate(graphValidator, graph);
    assertEquals(3, errors.size());
    assertEquals(GraphErrorCode.UNREACHABLE_NODE, errors.get(0).code());
    assertEquals(GraphErrorCode.PARAMETER_INVALID, errors.get(1).code());
    assertEquals("Enter a valid http or https URL", errors.get(1).message());
    assertFalse(
        errors.get(1).message().contains("my_host"),
        "Parameter value must never appear in error message");
    assertEquals(GraphErrorCode.EXPRESSION_INVALID, errors.get(2).code());
  }

  @Test
  void saveDraftReturnsParameterInvalidAndManualAndWebhookRunsAreRefused() {
    WorkspaceId workspaceId = new WorkspaceId(UUID.randomUUID());
    UserId userId = new UserId(UUID.randomUUID());
    WorkflowId workflowId = new WorkflowId(UUID.randomUUID());
    Instant now = Instant.parse("2026-12-23T12:00:00Z");

    WorkflowGraph badManualGraph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("t1"),
                    NodeType.MANUAL_TRIGGER,
                    "Start",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("h1"),
                    NodeType.HTTP_REQUEST,
                    "Call API",
                    Map.of("method", "GET", "url", "http://my_host/items"),
                    new Position(300, 0))),
            List.of(new Edge(new NodeId("t1"), "main", new NodeId("h1"))));

    WorkflowGraph badWebhookGraph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("w1"),
                    NodeType.WEBHOOK_TRIGGER,
                    "Webhook",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("h1"),
                    NodeType.HTTP_REQUEST,
                    "Call API",
                    Map.of("method", "GET", "url", "http://my_host/items"),
                    new Position(300, 0))),
            List.of(new Edge(new NodeId("w1"), "main", new NodeId("h1"))));

    Workflow[] stored = {
      new Workflow(workflowId, workspaceId, "Flow", badManualGraph, 1L, userId, now, now)
    };

    WorkspaceRepository workspaceRepo =
        new WorkspaceRepository() {
          @Override
          public Membership createWithOwner(NewWorkspace workspace, UserId ownerId) {
            throw new UnsupportedOperationException();
          }

          @Override
          public List<Membership> findMembershipsOf(UserId uid) {
            throw new UnsupportedOperationException();
          }

          @Override
          public Optional<Membership> findMembership(WorkspaceId wsId, UserId uid) {
            Workspace ws = new Workspace(wsId, "Acme", WorkspaceSlug.parse("acme"), now);
            return Optional.of(new Membership(ws, Role.OWNER));
          }
        };

    WorkflowRepository wfRepo =
        new WorkflowRepository() {
          @Override
          public Workflow create(NewWorkflow newWorkflow) {
            throw new UnsupportedOperationException();
          }

          @Override
          public List<WorkflowSummary> listByWorkspace(WorkspaceId wsId) {
            return List.of();
          }

          @Override
          public Optional<Workflow> find(WorkspaceId wsId, WorkflowId id) {
            return Optional.of(stored[0]);
          }

          @Override
          public SaveWorkflowResult saveDraft(
              WorkspaceId wsId,
              WorkflowId id,
              String name,
              WorkflowGraph graph,
              long expectedRevision) {
            stored[0] = new Workflow(id, wsId, name, graph, expectedRevision + 1, userId, now, now);
            return new SaveWorkflowResult.Saved(stored[0]);
          }

          @Override
          public PublishWorkflowResult publish(
              WorkspaceId wsId,
              WorkflowId id,
              long expectedRevision,
              String message,
              UserId publishedBy,
              Function<WorkflowGraph, List<GraphError>> validator) {
            throw new UnsupportedOperationException();
          }

          @Override
          public Optional<WorkflowVersionList> listVersions(
              WorkspaceId wsId, WorkflowId id, int limit, Integer before) {
            throw new UnsupportedOperationException();
          }

          @Override
          public Optional<WorkflowVersionDetail> findVersion(
              WorkspaceId wsId, WorkflowId id, int versionNumber) {
            throw new UnsupportedOperationException();
          }
        };

    RunRepository unusedRunRepo =
        new RunRepository() {
          @Override
          public StartedRun startManualRun(
              WorkspaceId wsId,
              WorkflowId wfId,
              WorkflowGraph graph,
              Map<String, Object> payload,
              UserId triggeredBy) {
            throw new AssertionError("startManualRun must not be called");
          }

          @Override
          public StartedRun startWebhookRun(
              WorkspaceId wsId,
              WorkflowId wfId,
              WorkflowGraph graph,
              NodeId triggerNodeId,
              Map<String, Object> payload,
              UserId triggeredBy) {
            throw new AssertionError("startWebhookRun must not be called");
          }

          @Override
          public StartedRun startLiveWebhookRun(
              WorkspaceId wsId,
              WorkflowId wfId,
              UUID workflowVersionId,
              WorkflowGraph graph,
              NodeId triggerNodeId,
              Map<String, Object> payload,
              UserId triggeredBy) {
            throw new AssertionError("startLiveWebhookRun must not be called");
          }

          @Override
          public StartedRun startStepTest(
              WorkspaceId wsId,
              WorkflowId wfId,
              WorkflowGraph graph,
              NodeId targetNodeId,
              Map<String, Object> input,
              RunId sourceRunId,
              UserId triggeredBy) {
            throw new AssertionError("startStepTest must not be called");
          }

          @Override
          public boolean existsNormalRun(WorkspaceId wsId, WorkflowId wfId, RunId runId) {
            return false;
          }

          @Override
          public List<WorkflowRunSummary> listByWorkflow(
              WorkspaceId wsId, WorkflowId wfId, int limit) {
            return List.of();
          }

          @Override
          public Optional<WorkflowRunDetail> findRun(
              WorkspaceId wsId, WorkflowId wfId, RunId runId) {
            return Optional.empty();
          }
        };

    WorkflowService workflowService = new WorkflowService(workspaceRepo, wfRepo, graphValidator);
    WorkflowWithErrors saved =
        workflowService.saveDraft(userId, workspaceId, workflowId, "Flow", badManualGraph, 1L);
    assertEquals(1, saved.errors().size());
    assertEquals(GraphErrorCode.PARAMETER_INVALID, saved.errors().getFirst().code());
    assertEquals("Enter a valid http or https URL", saved.errors().getFirst().message());

    RunService runService = new RunService(workspaceRepo, wfRepo, unusedRunRepo, graphValidator);
    RunInvalidWorkflowException manualEx =
        assertThrows(
            RunInvalidWorkflowException.class,
            () -> runService.startManualRun(userId, workspaceId, workflowId, Map.of()));
    assertTrue(
        manualEx.errors().stream().anyMatch(e -> e.code() == GraphErrorCode.PARAMETER_INVALID));

    // Switch stored workflow to webhook trigger with invalid HTTP URL and verify webhook run is
    // refused.
    stored[0] =
        new Workflow(workflowId, workspaceId, "Flow", badWebhookGraph, 2L, userId, now, now);
    OpaqueToken rawToken = OpaqueToken.generate(new SecureRandom());
    WebhookRepository webhookRepo =
        new WebhookRepository() {
          @Override
          public void upsert(
              WorkflowId wfId, NodeId nodeId, TokenHash tokenHash, UserId createdBy) {
            throw new UnsupportedOperationException();
          }

          @Override
          public void delete(WorkflowId wfId, NodeId nodeId) {
            throw new UnsupportedOperationException();
          }

          @Override
          public List<WebhookEndpointSummary> listByWorkflow(WorkflowId wfId) {
            return List.of();
          }

          @Override
          public Optional<WebhookTarget> findByTokenHash(TokenHash tokenHash) {
            return Optional.of(
                new WebhookTarget(
                    workspaceId,
                    workflowId,
                    new NodeId("w1"),
                    userId,
                    UUID.randomUUID(),
                    stored[0].graph()));
          }
        };
    WebhookService webhookService =
        new WebhookService(
            workspaceRepo, wfRepo, webhookRepo, unusedRunRepo, graphValidator, new SecureRandom());
    WebhookWorkflowInvalidException webhookEx =
        assertThrows(
            WebhookWorkflowInvalidException.class,
            () -> webhookService.trigger(rawToken.value(), Map.of()));
    assertTrue(
        webhookEx.errors().stream().anyMatch(e -> e.code() == GraphErrorCode.PARAMETER_INVALID));

    // Wrong If setting (greaterThan with non-number) is also refused on both manual and webhook
    // runs.
    WorkflowGraph badIfManual =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("t1"),
                    NodeType.MANUAL_TRIGGER,
                    "Start",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("if1"),
                    NodeType.IF,
                    "Check",
                    Map.of("path", "score", "operator", "greaterThan", "value", "abc"),
                    new Position(300, 0))),
            List.of(new Edge(new NodeId("t1"), "main", new NodeId("if1"))));
    stored[0] = new Workflow(workflowId, workspaceId, "Flow", badIfManual, 3L, userId, now, now);
    RunInvalidWorkflowException ifManualEx =
        assertThrows(
            RunInvalidWorkflowException.class,
            () -> runService.startManualRun(userId, workspaceId, workflowId, Map.of()));
    assertTrue(
        ifManualEx.errors().stream()
            .anyMatch(e ->
                e.code() == GraphErrorCode.PARAMETER_INVALID
                    && "Enter a number".equals(e.message())));

    WorkflowGraph badIfWebhook =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("w1"),
                    NodeType.WEBHOOK_TRIGGER,
                    "Webhook",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("if1"),
                    NodeType.IF,
                    "Check",
                    Map.of("path", "score", "operator", "greaterThan", "value", "abc"),
                    new Position(300, 0))),
            List.of(new Edge(new NodeId("w1"), "main", new NodeId("if1"))));
    stored[0] = new Workflow(workflowId, workspaceId, "Flow", badIfWebhook, 4L, userId, now, now);
    WebhookWorkflowInvalidException ifWebhookEx =
        assertThrows(
            WebhookWorkflowInvalidException.class,
            () -> webhookService.trigger(rawToken.value(), Map.of()));
    assertTrue(
        ifWebhookEx.errors().stream()
            .anyMatch(e ->
                e.code() == GraphErrorCode.PARAMETER_INVALID
                    && "Enter a number".equals(e.message())));
  }
}
