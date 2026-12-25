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
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.NewWorkspace;
import io.flowloom.security.workspace.Role;
import io.flowloom.security.workspace.Workspace;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceNotFoundException;
import io.flowloom.security.workspace.WorkspaceRepository;
import io.flowloom.security.workspace.WorkspaceSlug;
import java.time.Instant;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class WorkflowServiceTest {

  private FakeWorkspaceRepository workspaceRepository;
  private FakeWorkflowRepository workflowRepository;
  private WorkflowService service;

  private UserId owner;
  private UserId editor;
  private UserId viewer;
  private UserId outsider;
  private WorkspaceId workspaceA;
  private WorkspaceId workspaceB;

  @BeforeEach
  void setUp() {
    workspaceRepository = new FakeWorkspaceRepository();
    workflowRepository = new FakeWorkflowRepository();
    service = new WorkflowService(workspaceRepository, workflowRepository, new GraphValidator());

    owner = new UserId(UUID.randomUUID());
    editor = new UserId(UUID.randomUUID());
    viewer = new UserId(UUID.randomUUID());
    outsider = new UserId(UUID.randomUUID());

    workspaceA = new WorkspaceId(UUID.randomUUID());
    workspaceB = new WorkspaceId(UUID.randomUUID());
    workspaceRepository.addMembership(workspaceA, "ws-a", owner, Role.OWNER);
    workspaceRepository.addMembership(workspaceA, "ws-a", editor, Role.EDITOR);
    workspaceRepository.addMembership(workspaceA, "ws-a", viewer, Role.VIEWER);
    workspaceRepository.addMembership(workspaceB, "ws-b", owner, Role.OWNER);
  }

  @Test
  void createStartsWithEmptyGraphRevision1AndReturnsEmptyGraphValidationError() {
    WorkflowWithErrors created = service.create(owner, workspaceA, "  Lead Triage  ");
    assertEquals("Lead Triage", created.workflow().name());
    assertEquals(1L, created.workflow().revision());
    assertEquals(List.of(), created.workflow().graph().nodes());
    assertEquals(List.of(), created.workflow().graph().edges());
    assertEquals(1, created.errors().size());
    assertEquals(GraphErrorCode.EMPTY_GRAPH, created.errors().getFirst().code());
  }

  @Test
  void viewerCanListAndGetButCannotCreateOrSaveDraft() {
    WorkflowWithErrors created = service.create(editor, workspaceA, "Pipeline");

    List<WorkflowSummary> summaries = service.list(viewer, workspaceA);
    assertEquals(1, summaries.size());
    assertEquals(created.workflow().id(), summaries.getFirst().id());

    WorkflowWithErrors loaded = service.get(viewer, workspaceA, created.workflow().id());
    assertEquals(created.workflow().id(), loaded.workflow().id());

    assertThrows(
        WorkflowForbiddenException.class, () -> service.create(viewer, workspaceA, "Nope"));
    assertThrows(
        WorkflowForbiddenException.class,
        () ->
            service.saveDraft(
                viewer,
                workspaceA,
                created.workflow().id(),
                "Nope",
                new WorkflowGraph(List.of(), List.of()),
                1L));
  }

  @Test
  void nonMemberGetsWorkspaceNotFoundOnAllOperations() {
    WorkflowWithErrors created = service.create(owner, workspaceA, "Pipeline");
    assertThrows(WorkspaceNotFoundException.class, () -> service.create(outsider, workspaceA, "X"));
    assertThrows(WorkspaceNotFoundException.class, () -> service.list(outsider, workspaceA));
    assertThrows(
        WorkspaceNotFoundException.class,
        () -> service.get(outsider, workspaceA, created.workflow().id()));
    assertThrows(
        WorkspaceNotFoundException.class,
        () ->
            service.saveDraft(
                outsider,
                workspaceA,
                created.workflow().id(),
                "X",
                new WorkflowGraph(List.of(), List.of()),
                1L));
  }

  @Test
  void missingOrOtherWorkspaceWorkflowThrowsWorkflowNotFound() {
    WorkflowWithErrors inA = service.create(owner, workspaceA, "In A");
    WorkflowId randomId = new WorkflowId(UUID.randomUUID());

    assertThrows(WorkflowNotFoundException.class, () -> service.get(owner, workspaceA, randomId));
    assertThrows(
        WorkflowNotFoundException.class, () -> service.get(owner, workspaceB, inA.workflow().id()));
    assertThrows(
        WorkflowNotFoundException.class,
        () ->
            service.saveDraft(
                owner,
                workspaceB,
                inA.workflow().id(),
                "Moved?",
                new WorkflowGraph(List.of(), List.of()),
                1L));
  }

  @Test
  void saveDraftIncrementsRevisionValidatesGraphAndRejectsStaleRevision() {
    WorkflowWithErrors created = service.create(owner, workspaceA, "Draft 1");
    WorkflowGraph validGraph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("t1"),
                    NodeType.MANUAL_TRIGGER,
                    "Start",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("n1"),
                    NodeType.SET,
                    "Set",
                    Map.of("values", Map.of("ok", true)),
                    new Position(100, 0))),
            List.of(new Edge(new NodeId("t1"), "main", new NodeId("n1"))));

    WorkflowWithErrors saved =
        service.saveDraft(editor, workspaceA, created.workflow().id(), "Draft 2", validGraph, 1L);
    assertEquals(2L, saved.workflow().revision());
    assertEquals("Draft 2", saved.workflow().name());
    assertTrue(saved.errors().isEmpty());

    WorkflowRevisionConflictException conflict =
        assertThrows(
            WorkflowRevisionConflictException.class,
            () ->
                service.saveDraft(
                    editor, workspaceA, created.workflow().id(), "Stale", validGraph, 1L));
    assertEquals(2L, conflict.currentRevision());
  }

  @Test
  void nameValidationUsesCodePointsAndRejectsBlankControlCharsAndOver100() {
    String hundredEmoji = "\uD83D\uDE00".repeat(100);
    String oneHundredOneEmoji = "\uD83D\uDE00".repeat(101);

    WorkflowWithErrors ok = service.create(owner, workspaceA, hundredEmoji);
    assertEquals(hundredEmoji, ok.workflow().name());

    for (String bad : new String[] {null, "", "   ", "a\u0000b", oneHundredOneEmoji}) {
      WorkflowValidationException ex =
          assertThrows(
              WorkflowValidationException.class, () -> service.create(owner, workspaceA, bad));
      assertEquals(1, ex.violations().size());
      assertEquals("name", ex.violations().getFirst().field());
      assertEquals("invalid_name", ex.violations().getFirst().code());
    }
  }

  private static final class FakeWorkspaceRepository implements WorkspaceRepository {
    private final Map<String, Membership> memberships = new LinkedHashMap<>();

    void addMembership(WorkspaceId wsId, String slug, UserId userId, Role role) {
      Workspace ws = new Workspace(wsId, slug, WorkspaceSlug.parse(slug), Instant.now());
      memberships.put(wsId.value() + ":" + userId.value(), new Membership(ws, role));
    }

    @Override
    public Membership createWithOwner(NewWorkspace newWorkspace, UserId owner) {
      throw new UnsupportedOperationException();
    }

    @Override
    public List<Membership> findMembershipsOf(UserId user) {
      throw new UnsupportedOperationException();
    }

    @Override
    public Optional<Membership> findMembership(WorkspaceId id, UserId user) {
      return Optional.ofNullable(memberships.get(id.value() + ":" + user.value()));
    }
  }

  private static final class FakeWorkflowRepository implements WorkflowRepository {
    private final Map<WorkflowId, Workflow> store = new LinkedHashMap<>();
    private long clockTick = 1_000;

    @Override
    public Workflow create(NewWorkflow newWorkflow) {
      Instant now = Instant.ofEpochSecond(clockTick++);
      Workflow wf =
          new Workflow(
              new WorkflowId(UUID.randomUUID()),
              newWorkflow.workspaceId(),
              newWorkflow.name(),
              newWorkflow.graph(),
              1L,
              newWorkflow.createdBy(),
              now,
              now);
      store.put(wf.id(), wf);
      return wf;
    }

    @Override
    public List<WorkflowSummary> listByWorkspace(WorkspaceId workspaceId) {
      return store.values().stream()
          .filter(wf -> wf.workspaceId().equals(workspaceId))
          .sorted(
              Comparator.comparing(Workflow::updatedAt)
                  .reversed()
                  .thenComparing(wf -> wf.id().value()))
          .map(wf -> new WorkflowSummary(wf.id(), wf.name(), wf.updatedAt()))
          .toList();
    }

    @Override
    public Optional<Workflow> find(WorkspaceId workspaceId, WorkflowId workflowId) {
      Workflow wf = store.get(workflowId);
      if (wf == null || !wf.workspaceId().equals(workspaceId)) {
        return Optional.empty();
      }
      return Optional.of(wf);
    }

    @Override
    public SaveWorkflowResult saveDraft(
        WorkspaceId workspaceId,
        WorkflowId workflowId,
        String name,
        WorkflowGraph graph,
        long expectedRevision) {
      Workflow existing = store.get(workflowId);
      if (existing == null || !existing.workspaceId().equals(workspaceId)) {
        return new SaveWorkflowResult.NotFound();
      }
      if (existing.revision() != expectedRevision) {
        return new SaveWorkflowResult.StaleRevision(existing.revision());
      }
      Workflow updated =
          new Workflow(
              existing.id(),
              existing.workspaceId(),
              name,
              graph,
              existing.revision() + 1,
              existing.createdBy(),
              existing.createdAt(),
              Instant.ofEpochSecond(clockTick++));
      store.put(updated.id(), updated);
      return new SaveWorkflowResult.Saved(updated);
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
  }
}
