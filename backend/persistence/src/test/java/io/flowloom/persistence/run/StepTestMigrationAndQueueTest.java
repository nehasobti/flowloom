package io.flowloom.persistence.run;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.engine.run.NodeExecutionStatus;
import io.flowloom.engine.run.RunStatus;
import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.persistence.identity.JdbcUserRepository;
import io.flowloom.persistence.workflow.JdbcWorkflowRepository;
import io.flowloom.persistence.workflow.WorkflowGraphJson;
import io.flowloom.persistence.workspace.JdbcWorkspaceRepository;
import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.NewUser;
import io.flowloom.security.identity.User;
import io.flowloom.security.run.StartedRun;
import io.flowloom.security.run.WorkflowRunDetail;
import io.flowloom.security.workflow.NewWorkflow;
import io.flowloom.security.workflow.Workflow;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.NewWorkspace;
import io.flowloom.security.workspace.WorkspaceSlug;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@Testcontainers
class StepTestMigrationAndQueueTest {

  @Container
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @Test
  void migrationV7AppliesOverExistingRunsAndWorkerCrashFailsStepTest() {
    // Migrate only to V6 first, insert an existing normal run, then migrate to V7.
    Flyway.configure()
        .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
        .locations("classpath:db/migration")
        .target("6")
        .load()
        .migrate();

    PGSimpleDataSource dataSource = new PGSimpleDataSource();
    dataSource.setURL(postgres.getJdbcUrl());
    dataSource.setUser(postgres.getUsername());
    dataSource.setPassword(postgres.getPassword());

    JdbcClient jdbcClient = JdbcClient.create(dataSource);
    DataSourceTransactionManager txManager = new DataSourceTransactionManager(dataSource);
    WorkflowGraphJson graphJson = new WorkflowGraphJson();
    JsonMapCodec mapCodec = new JsonMapCodec();

    JdbcUserRepository userRepository = new JdbcUserRepository(jdbcClient);
    JdbcWorkspaceRepository workspaceRepository = new JdbcWorkspaceRepository(jdbcClient);
    JdbcWorkflowRepository workflowRepository =
        new JdbcWorkflowRepository(jdbcClient, txManager, graphJson);
    JdbcRunRepository runRepository =
        new JdbcRunRepository(jdbcClient, txManager, graphJson, mapCodec);
    JdbcJobQueue jobQueue = new JdbcJobQueue(jdbcClient, txManager, graphJson, mapCodec);

    User alice =
        userRepository.create(
            new NewUser(EmailAddress.parse("alice@example.com"), "$argon2id$test", "Alice"));
    Membership ws =
        workspaceRepository.createWithOwner(
            new NewWorkspace("Acme", WorkspaceSlug.parse("acme")), alice.id());

    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("t1"),
                    NodeType.MANUAL_TRIGGER,
                    "Start",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("s1"),
                    NodeType.SET,
                    "Tag",
                    Map.of("values", Map.of("x", 1)),
                    new Position(100, 0)),
                new Node(
                    new NodeId("s2"),
                    NodeType.SET,
                    "After",
                    Map.of("values", Map.of("y", 2)),
                    new Position(200, 0))),
            List.of(
                new Edge(new NodeId("t1"), "main", new NodeId("s1")),
                new Edge(new NodeId("s1"), "main", new NodeId("s2"))));
    Workflow workflow =
        workflowRepository.create(
            new NewWorkflow(ws.workspace().id(), "Existing Flow", graph, alice.id()));

    // Insert a pre-V7 manual run directly (before source_run_id exists)
    UUID preV7RunId =
        jdbcClient
            .sql(
                """
                INSERT INTO workflow_runs (workspace_id, workflow_id, status, graph, trigger_type, trigger_payload, created_by)
                VALUES (:ws, :wf, 'succeeded', CAST(:g AS jsonb), 'manual', '{}'::jsonb, :u)
                RETURNING id
                """)
            .param("ws", ws.workspace().id().value())
            .param("wf", workflow.id().value())
            .param("g", graphJson.toJson(graph))
            .param("u", alice.id().value())
            .query(UUID.class)
            .single();

    // Apply V7 on top of existing runs
    Flyway.configure()
        .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
        .locations("classpath:db/migration")
        .load()
        .migrate();

    Boolean sourceRunIsNull =
        jdbcClient
            .sql("SELECT source_run_id IS NULL FROM workflow_runs WHERE id = :id")
            .param("id", preV7RunId)
            .query(Boolean.class)
            .single();
    assertTrue(Boolean.TRUE.equals(sourceRunIsNull));

    // Start a step test on s1: max_attempts must be 1, and it must not appear in listByWorkflow
    StartedRun testRun =
        runRepository.startStepTest(
            ws.workspace().id(),
            workflow.id(),
            graph,
            new NodeId("s1"),
            Map.of("k", "v"),
            null,
            alice.id());

    assertEquals(1, runRepository.listByWorkflow(ws.workspace().id(), workflow.id(), 50).size());
    assertFalse(runRepository.existsNormalRun(ws.workspace().id(), workflow.id(), testRun.id()));

    // Claim job (attempt 1 of 1), simulate worker crash (expire lease), run reaper -> run fails
    ClaimedJob claimed = jobQueue.claim("dead-worker", Duration.ofSeconds(30)).orElseThrow();
    assertEquals(1, claimed.attempt());
    assertEquals(1, claimed.maxAttempts());

    jdbcClient
        .sql("UPDATE jobs SET locked_until = now() - interval '10 seconds' WHERE id = :id")
        .param("id", claimed.jobId())
        .update();

    // Another worker must NOT re-claim because attempts == max_attempts (1 == 1)
    assertEquals(Optional.empty(), jobQueue.claim("other-worker", Duration.ofSeconds(30)));

    int reaped = jobQueue.failExhaustedJobs();
    assertEquals(1, reaped);

    WorkflowRunDetail detail =
        runRepository.findRun(ws.workspace().id(), workflow.id(), testRun.id()).orElseThrow();
    assertEquals(RunStatus.FAILED, detail.status());
    assertEquals("step_test", detail.triggerType());
    assertEquals("worker_lost", detail.errorCode());
    assertEquals(1, detail.nodes().size());
    assertEquals(NodeExecutionStatus.FAILED, detail.nodes().getFirst().status());
    assertTrue(detail.finishedAt() != null);
  }
}
