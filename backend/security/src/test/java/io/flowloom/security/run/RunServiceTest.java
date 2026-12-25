package io.flowloom.security.run;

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
import io.flowloom.engine.run.RunStatus;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workflow.NewWorkflow;
import io.flowloom.security.workflow.PublishWorkflowResult;
import io.flowloom.security.workflow.SaveWorkflowResult;
import io.flowloom.security.workflow.Workflow;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workflow.WorkflowRepository;
import io.flowloom.security.workflow.WorkflowSummary;
import io.flowloom.security.workflow.WorkflowVersionDetail;
import io.flowloom.security.workflow.WorkflowVersionList;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.NewWorkspace;
import io.flowloom.security.workspace.Role;
import io.flowloom.security.workspace.Workspace;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceRepository;
import io.flowloom.security.workspace.WorkspaceSlug;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import org.junit.jupiter.api.Test;

class RunServiceTest {

  private static final UserId USER_ID = new UserId(UUID.randomUUID());
  private static final WorkspaceId WORKSPACE_ID = new WorkspaceId(UUID.randomUUID());
  private static final WorkflowId WORKFLOW_ID = new WorkflowId(UUID.randomUUID());

  @Test
  void manualTriggerUsesStartManualRunUnchanged() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("m1"),
                    NodeType.MANUAL_TRIGGER,
                    "Start",
                    Map.of(),
                    new Position(0, 0))),
            List.of());
    RecordingRunRepository runRepo = new RecordingRunRepository();
    RunService service = createService(graph, runRepo);

    Map<String, Object> payload = Map.of("amount", 250);
    StartedRun started = service.startManualRun(USER_ID, WORKSPACE_ID, WORKFLOW_ID, payload);

    assertEquals(RunStatus.QUEUED, started.status());
    assertEquals("manual", runRepo.lastMethod);
    assertEquals(payload, runRepo.lastPayload);
  }

  @Test
  void webhookOnlyTriggerUsesStartWebhookRunWithWrappedPayload() {
    NodeId hookId = new NodeId("w1");
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                new Node(hookId, NodeType.WEBHOOK_TRIGGER, "Webhook", Map.of(), new Position(0, 0)),
                new Node(
                    new NodeId("s1"),
                    NodeType.SET,
                    "Tag",
                    Map.of("values", Map.of("ok", true)),
                    new Position(200, 0))),
            List.of(new Edge(hookId, "main", new NodeId("s1"))));
    RecordingRunRepository runRepo = new RecordingRunRepository();
    RunService service = createService(graph, runRepo);

    Map<String, Object> payload = Map.of("amount", 250);
    StartedRun started = service.startManualRun(USER_ID, WORKSPACE_ID, WORKFLOW_ID, payload);

    assertEquals(RunStatus.QUEUED, started.status());
    assertEquals("webhook", runRepo.lastMethod);
    assertEquals(hookId, runRepo.lastWebhookNodeId);
    assertEquals(
        Map.of("body", payload, "query", Map.of(), "headers", Map.of()), runRepo.lastPayload);
  }

  @Test
  void graphWithNoTriggerThrowsInvalidWorkflow() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("s1"),
                    NodeType.SET,
                    "Tag",
                    Map.of("values", Map.of("ok", true)),
                    new Position(0, 0))),
            List.of());
    RecordingRunRepository runRepo = new RecordingRunRepository();
    RunService service = createService(graph, runRepo);

    RunInvalidWorkflowException ex =
        assertThrows(
            RunInvalidWorkflowException.class,
            () -> service.startManualRun(USER_ID, WORKSPACE_ID, WORKFLOW_ID, Map.of()));
    assertTrue(ex.errors().stream().anyMatch(err -> err.code() == GraphErrorCode.NO_TRIGGER));
  }

  private static RunService createService(WorkflowGraph graph, RecordingRunRepository runRepo) {
    Workspace workspace =
        new Workspace(WORKSPACE_ID, "Acme", WorkspaceSlug.parse("acme"), Instant.now());
    WorkspaceRepository wsRepo =
        new WorkspaceRepository() {
          @Override
          public Membership createWithOwner(NewWorkspace newWorkspace, UserId owner) {
            throw new UnsupportedOperationException();
          }

          @Override
          public List<Membership> findMembershipsOf(UserId user) {
            return List.of(new Membership(workspace, Role.OWNER));
          }

          @Override
          public Optional<Membership> findMembership(WorkspaceId id, UserId user) {
            return Optional.of(new Membership(workspace, Role.OWNER));
          }
        };

    Workflow workflow =
        new Workflow(
            WORKFLOW_ID, WORKSPACE_ID, "Flow", graph, 1L, USER_ID, Instant.now(), Instant.now());
    WorkflowRepository wfRepo =
        new WorkflowRepository() {
          @Override
          public Workflow create(NewWorkflow newWorkflow) {
            throw new UnsupportedOperationException();
          }

          @Override
          public List<WorkflowSummary> listByWorkspace(WorkspaceId workspaceId) {
            throw new UnsupportedOperationException();
          }

          @Override
          public Optional<Workflow> find(WorkspaceId workspaceId, WorkflowId workflowId) {
            return Optional.of(workflow);
          }

          @Override
          public SaveWorkflowResult saveDraft(
              WorkspaceId workspaceId,
              WorkflowId workflowId,
              String name,
              WorkflowGraph g,
              long expectedRevision) {
            throw new UnsupportedOperationException();
          }

          @Override
          public PublishWorkflowResult publish(
              WorkspaceId workspaceId,
              WorkflowId workflowId,
              long expectedRevision,
              String message,
              UserId publishedBy,
              Function<WorkflowGraph, List<GraphError>> validator) {
            throw new UnsupportedOperationException();
          }

          @Override
          public Optional<WorkflowVersionList> listVersions(
              WorkspaceId workspaceId, WorkflowId workflowId, int limit, Integer before) {
            throw new UnsupportedOperationException();
          }

          @Override
          public Optional<WorkflowVersionDetail> findVersion(
              WorkspaceId workspaceId, WorkflowId workflowId, int versionNumber) {
            throw new UnsupportedOperationException();
          }
        };

    return new RunService(wsRepo, wfRepo, runRepo, new GraphValidator());
  }

  private static final class RecordingRunRepository implements RunRepository {
    String lastMethod;
    NodeId lastWebhookNodeId;
    Map<String, Object> lastPayload;

    @Override
    public StartedRun startManualRun(
        WorkspaceId workspaceId,
        WorkflowId workflowId,
        WorkflowGraph graph,
        Map<String, Object> triggerPayload,
        UserId createdBy) {
      this.lastMethod = "manual";
      this.lastPayload = triggerPayload;
      return new StartedRun(new RunId(UUID.randomUUID()), RunStatus.QUEUED);
    }

    @Override
    public StartedRun startWebhookRun(
        WorkspaceId workspaceId,
        WorkflowId workflowId,
        WorkflowGraph graph,
        NodeId triggerNodeId,
        Map<String, Object> triggerPayload,
        UserId createdBy) {
      this.lastMethod = "webhook";
      this.lastWebhookNodeId = triggerNodeId;
      this.lastPayload = triggerPayload;
      return new StartedRun(new RunId(UUID.randomUUID()), RunStatus.QUEUED);
    }

    @Override
    public StartedRun startLiveWebhookRun(
        WorkspaceId workspaceId,
        WorkflowId workflowId,
        UUID workflowVersionId,
        WorkflowGraph graph,
        NodeId triggerNodeId,
        Map<String, Object> triggerPayload,
        UserId createdBy) {
      this.lastMethod = "live_webhook";
      this.lastWebhookNodeId = triggerNodeId;
      this.lastPayload = triggerPayload;
      return new StartedRun(new RunId(UUID.randomUUID()), RunStatus.QUEUED);
    }

    @Override
    public StartedRun startStepTest(
        WorkspaceId workspaceId,
        WorkflowId workflowId,
        WorkflowGraph graph,
        NodeId targetNodeId,
        Map<String, Object> input,
        RunId sourceRunId,
        UserId createdBy) {
      this.lastMethod = "step_test";
      this.lastPayload = input;
      return new StartedRun(new RunId(UUID.randomUUID()), RunStatus.QUEUED);
    }

    @Override
    public boolean existsNormalRun(WorkspaceId workspaceId, WorkflowId workflowId, RunId runId) {
      return false;
    }

    @Override
    public List<WorkflowRunSummary> listByWorkflow(
        WorkspaceId workspaceId, WorkflowId workflowId, int limit) {
      return List.of();
    }

    @Override
    public Optional<WorkflowRunDetail> findRun(
        WorkspaceId workspaceId, WorkflowId workflowId, RunId runId) {
      return Optional.empty();
    }
  }
}
