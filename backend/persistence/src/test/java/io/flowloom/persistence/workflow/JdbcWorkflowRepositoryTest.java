package io.flowloom.persistence.workflow;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.persistence.identity.JdbcUserRepository;
import io.flowloom.persistence.workspace.JdbcWorkspaceRepository;
import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.NewUser;
import io.flowloom.security.identity.User;
import io.flowloom.security.workflow.NewWorkflow;
import io.flowloom.security.workflow.SaveWorkflowResult;
import io.flowloom.security.workflow.Workflow;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workflow.WorkflowSummary;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.NewWorkspace;
import io.flowloom.security.workspace.WorkspaceSlug;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@Testcontainers
class JdbcWorkflowRepositoryTest {

  @Container
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  private static JdbcClient jdbcClient;
  private static JdbcUserRepository userRepository;
  private static JdbcWorkspaceRepository workspaceRepository;
  private static JdbcWorkflowRepository workflowRepository;

  private User alice;
  private Membership wsA;
  private Membership wsB;

  @BeforeAll
  static void setUpDatabase() {
    Flyway.configure()
        .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
        .locations("classpath:db/migration")
        .load()
        .migrate();

    PGSimpleDataSource dataSource = new PGSimpleDataSource();
    dataSource.setURL(postgres.getJdbcUrl());
    dataSource.setUser(postgres.getUsername());
    dataSource.setPassword(postgres.getPassword());

    jdbcClient = JdbcClient.create(dataSource);
    DataSourceTransactionManager txManager = new DataSourceTransactionManager(dataSource);
    userRepository = new JdbcUserRepository(jdbcClient);
    workspaceRepository = new JdbcWorkspaceRepository(jdbcClient);
    workflowRepository = new JdbcWorkflowRepository(jdbcClient, txManager, new WorkflowGraphJson());
  }

  @BeforeEach
  void reset() {
    jdbcClient
        .sql(
            "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users")
        .update();
    alice =
        userRepository.create(
            new NewUser(EmailAddress.parse("alice@example.com"), "$argon2id$test", "Alice"));
    wsA =
        workspaceRepository.createWithOwner(
            new NewWorkspace("Workspace A", WorkspaceSlug.parse("ws-a")), alice.id());
    wsB =
        workspaceRepository.createWithOwner(
            new NewWorkspace("Workspace B", WorkspaceSlug.parse("ws-b")), alice.id());
  }

  @Test
  void createListOrderFindAndWorkspaceIsolation() {
    Workflow first =
        workflowRepository.create(
            new NewWorkflow(
                wsA.workspace().id(),
                "First",
                new WorkflowGraph(List.of(), List.of()),
                alice.id()));
    assertNotNull(first.id());
    assertEquals(7, first.id().value().version());
    assertEquals(1L, first.revision());

    Workflow second =
        workflowRepository.create(
            new NewWorkflow(
                wsA.workspace().id(),
                "Second",
                new WorkflowGraph(List.of(), List.of()),
                alice.id()));

    // Touch first so its updated_at becomes newer than second
    SaveWorkflowResult updatedFirst =
        workflowRepository.saveDraft(
            wsA.workspace().id(),
            first.id(),
            "First Updated",
            new WorkflowGraph(List.of(), List.of()),
            1L);
    assertTrue(updatedFirst instanceof SaveWorkflowResult.Saved);

    List<WorkflowSummary> listA = workflowRepository.listByWorkspace(wsA.workspace().id());
    assertEquals(2, listA.size());
    assertEquals(first.id(), listA.get(0).id());
    assertEquals(second.id(), listA.get(1).id());

    assertEquals(Optional.empty(), workflowRepository.find(wsB.workspace().id(), first.id()));
    assertTrue(workflowRepository.find(wsA.workspace().id(), first.id()).isPresent());
  }

  @Test
  void saveDraftHandlesSuccessNotFoundStaleRevisionAndNestedJsonRoundTrip() {
    Workflow created =
        workflowRepository.create(
            new NewWorkflow(
                wsA.workspace().id(),
                "Lead Flow",
                new WorkflowGraph(List.of(), List.of()),
                alice.id()));

    Map<String, Object> nested = new LinkedHashMap<>();
    nested.put("url", "https://example.com");
    nested.put("nested", Map.of("items", List.of(1, "two", true), "empty", Map.of()));
    nested.put("optional", null);

    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("t1"),
                    NodeType.MANUAL_TRIGGER,
                    "Start",
                    Map.of(),
                    new Position(10, 20)),
                new Node(
                    new NodeId("h1"),
                    NodeType.HTTP_REQUEST,
                    "Call API",
                    nested,
                    new Position(210, 20))),
            List.of(new Edge(new NodeId("t1"), "main", new NodeId("h1"))));

    SaveWorkflowResult savedResult =
        workflowRepository.saveDraft(wsA.workspace().id(), created.id(), "Lead Flow v2", graph, 1L);
    assertTrue(savedResult instanceof SaveWorkflowResult.Saved);
    Workflow saved = ((SaveWorkflowResult.Saved) savedResult).workflow();
    assertEquals(2L, saved.revision());
    assertEquals("Lead Flow v2", saved.name());
    assertEquals(graph, saved.graph());

    SaveWorkflowResult stale =
        workflowRepository.saveDraft(wsA.workspace().id(), created.id(), "Stale", graph, 1L);
    assertEquals(new SaveWorkflowResult.StaleRevision(2L), stale);

    SaveWorkflowResult missing =
        workflowRepository.saveDraft(
            wsA.workspace().id(), new WorkflowId(UUID.randomUUID()), "Missing", graph, 1L);
    assertEquals(new SaveWorkflowResult.NotFound(), missing);

    SaveWorkflowResult wrongWorkspace =
        workflowRepository.saveDraft(wsB.workspace().id(), created.id(), "Wrong WS", graph, 2L);
    assertEquals(new SaveWorkflowResult.NotFound(), wrongWorkspace);
  }

  @Test
  void concurrentSavesWithSameRevisionProduceOneSavedAndOneStaleRevision() throws Exception {
    Workflow created =
        workflowRepository.create(
            new NewWorkflow(
                wsA.workspace().id(),
                "Concurrent",
                new WorkflowGraph(List.of(), List.of()),
                alice.id()));
    WorkflowGraph graph = new WorkflowGraph(List.of(), List.of());

    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch start = new CountDownLatch(1);
    try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
      List<Callable<SaveWorkflowResult>> tasks = new ArrayList<>();
      for (int i = 0; i < 2; i++) {
        String name = "Writer " + i;
        tasks.add(() -> {
          ready.countDown();
          start.await();
          return workflowRepository.saveDraft(wsA.workspace().id(), created.id(), name, graph, 1L);
        });
      }
      List<Future<SaveWorkflowResult>> futures = new ArrayList<>();
      for (Callable<SaveWorkflowResult> task : tasks) {
        futures.add(pool.submit(task));
      }
      ready.await();
      start.countDown();

      int savedCount = 0;
      int staleCount = 0;
      for (Future<SaveWorkflowResult> f : futures) {
        SaveWorkflowResult res = f.get();
        if (res instanceof SaveWorkflowResult.Saved) {
          savedCount++;
        } else if (res instanceof SaveWorkflowResult.StaleRevision(long currentRevision)) {
          assertEquals(2L, currentRevision);
          staleCount++;
        }
      }
      assertEquals(1, savedCount);
      assertEquals(1, staleCount);
    }
  }
}
