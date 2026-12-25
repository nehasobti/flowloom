package io.flowloom.security.workflow;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.NewWorkspace;
import io.flowloom.security.workspace.Role;
import io.flowloom.security.workspace.Workspace;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceRepository;
import io.flowloom.security.workspace.WorkspaceSlug;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import org.junit.jupiter.api.Test;

class ExpressionParameterValidatorTest {

  @Test
  void acceptsValidTemplatesAndIgnoresNonTemplateStringsAndKeys() {
    Map<String, Object> values = new LinkedHashMap<>();
    values.put("greeting", "Hi {{ $json.name }}");
    values.put("amount", "{{ $json.price * 2 }}");
    values.put("plain", "Hello world");
    values.put("{{ broken_key", "ok");
    values.put("num", 42);
    values.put("flag", true);

    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("m1"),
                    NodeType.MANUAL_TRIGGER,
                    "Start",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("s1"),
                    NodeType.SET,
                    "Set",
                    Map.of("values", values, "keepInput", true),
                    new Position(200, 0))),
            List.of(new Edge(new NodeId("m1"), "main", new NodeId("s1"))));

    assertEquals(List.of(), ExpressionParameterValidator.validate(graph));
  }

  @Test
  void reportsUnclosedAndSyntaxErrorsInNestedMapsAndListsWithOneErrorPerField() {
    Map<String, Object> params = new LinkedHashMap<>();
    params.put("url", "https://api.example.com/{{ $json. }}");
    params.put("headers", Map.of("X-Test", "Bearer {{ $json.tok"));
    params.put(
        "body",
        Map.of("items", List.of(Map.of("name", "ok"), Map.of("label", "{{ 1 + }} and {{ 2 + }}"))));

    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("h1"), NodeType.HTTP_REQUEST, "Call", params, new Position(0, 0))),
            List.of());

    List<GraphError> errors = ExpressionParameterValidator.validate(graph);
    assertEquals(3, errors.size());
    assertTrue(errors.stream().allMatch(e -> e.code() == GraphErrorCode.EXPRESSION_INVALID));
    assertTrue(errors.stream().allMatch(e -> e.nodeId().equals(new NodeId("h1"))));

    assertTrue(errors.get(0).message().startsWith("url: "), errors.get(0).message());
    assertTrue(errors.get(0).message().contains("(at position "), errors.get(0).message());

    assertTrue(errors.get(1).message().startsWith("headers.X-Test: "), errors.get(1).message());

    // Two bad expressions in the same field -> max one error per field.
    assertTrue(
        errors.get(2).message().startsWith("body.items[1].label: "), errors.get(2).message());
  }

  @Test
  void saveDraftReturnsExpressionInvalidAndRunServiceBlocksManualRun() {
    UserId userId = new UserId(UUID.randomUUID());
    WorkspaceId workspaceId = new WorkspaceId(UUID.randomUUID());
    WorkflowId workflowId = new WorkflowId(UUID.randomUUID());
    Instant now = Instant.parse("2026-12-19T10:00:00Z");

    WorkflowGraph invalidExprGraph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("m1"),
                    NodeType.MANUAL_TRIGGER,
                    "Start",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("s1"),
                    NodeType.SET,
                    "Set",
                    Map.of("values", Map.of("greeting", "{{ 1 + }}"), "keepInput", true),
                    new Position(200, 0))),
            List.of(new Edge(new NodeId("m1"), "main", new NodeId("s1"))));

    Workflow stored =
        new Workflow(workflowId, workspaceId, "Expr Flow", invalidExprGraph, 2L, userId, now, now);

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

    WorkflowRepository workflowRepo =
        new WorkflowRepository() {
          @Override
          public Workflow create(NewWorkflow newWorkflow) {
            throw new UnsupportedOperationException();
          }

          @Override
          public List<WorkflowSummary> listByWorkspace(WorkspaceId wsId) {
            throw new UnsupportedOperationException();
          }

          @Override
          public Optional<Workflow> find(WorkspaceId wsId, WorkflowId wfId) {
            return Optional.of(stored);
          }

          @Override
          public SaveWorkflowResult saveDraft(
              WorkspaceId wsId,
              WorkflowId wfId,
              String name,
              WorkflowGraph graph,
              long expectedRevision) {
            return new SaveWorkflowResult.Saved(stored);
          }

          @Override
          public PublishWorkflowResult publish(
              WorkspaceId wsId,
              WorkflowId wfId,
              long expectedRevision,
              String message,
              UserId publishedBy,
              Function<WorkflowGraph, List<GraphError>> validator) {
            throw new UnsupportedOperationException();
          }

          @Override
          public Optional<WorkflowVersionList> listVersions(
              WorkspaceId wsId, WorkflowId wfId, int limit, Integer before) {
            throw new UnsupportedOperationException();
          }

          @Override
          public Optional<WorkflowVersionDetail> findVersion(
              WorkspaceId wsId, WorkflowId wfId, int versionNumber) {
            throw new UnsupportedOperationException();
          }
        };

    RunRepository runRepo =
        new RunRepository() {
          @Override
          public StartedRun startManualRun(
              WorkspaceId wsId,
              WorkflowId wfId,
              WorkflowGraph graph,
              Map<String, Object> payload,
              UserId triggeredBy) {
            throw new AssertionError("Run must not start when expression is invalid");
          }

          @Override
          public StartedRun startWebhookRun(
              WorkspaceId wsId,
              WorkflowId wfId,
              WorkflowGraph graph,
              NodeId triggerNodeId,
              Map<String, Object> payload,
              UserId triggeredBy) {
            throw new AssertionError("Run must not start when expression is invalid");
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
            throw new AssertionError("Run must not start when expression is invalid");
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
            throw new AssertionError("Step test must not start when expression is invalid");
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

    GraphValidator graphValidator = new GraphValidator();
    WorkflowService workflowService =
        new WorkflowService(workspaceRepo, workflowRepo, graphValidator);
    WorkflowWithErrors saved =
        workflowService.saveDraft(
            userId, workspaceId, workflowId, "Expr Flow", invalidExprGraph, 1L);
    assertEquals(1, saved.errors().size());
    assertEquals(GraphErrorCode.EXPRESSION_INVALID, saved.errors().getFirst().code());
    assertEquals(new NodeId("s1"), saved.errors().getFirst().nodeId());

    RunService runService = new RunService(workspaceRepo, workflowRepo, runRepo, graphValidator);
    RunInvalidWorkflowException ex =
        assertThrows(
            RunInvalidWorkflowException.class,
            () -> runService.startManualRun(userId, workspaceId, workflowId, Map.of()));
    assertEquals(1, ex.errors().size());
    assertEquals(GraphErrorCode.EXPRESSION_INVALID, ex.errors().getFirst().code());
  }
}
