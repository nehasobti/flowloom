package io.flowloom.worker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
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
import io.flowloom.persistence.run.JdbcRunRepository;
import io.flowloom.persistence.run.JsonMapCodec;
import io.flowloom.persistence.workflow.JdbcWorkflowRepository;
import io.flowloom.persistence.workflow.WorkflowGraphJson;
import io.flowloom.persistence.workspace.JdbcWorkspaceRepository;
import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.NewUser;
import io.flowloom.security.identity.User;
import io.flowloom.security.run.NodeExecutionRecord;
import io.flowloom.security.run.StartedRun;
import io.flowloom.security.run.WorkflowRunDetail;
import io.flowloom.security.workflow.NewWorkflow;
import io.flowloom.security.workflow.Workflow;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.NewWorkspace;
import io.flowloom.security.workspace.WorkspaceSlug;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@Testcontainers
class WorkerIntegrationTest {

  @Container
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @Test
  void workerPropertiesRejectInvalidIntervals() {
    assertThrows(
        IllegalArgumentException.class,
        () ->
            new WorkerProperties(
                "w1",
                2,
                Duration.ofMillis(100),
                Duration.ofSeconds(20),
                Duration.ofSeconds(10),
                Duration.ofSeconds(10),
                new WorkerProperties.HttpProperties(List.of())));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            new WorkerProperties(
                "w1",
                2,
                Duration.ofMillis(100),
                Duration.ofSeconds(30),
                Duration.ofSeconds(10),
                Duration.ZERO,
                new WorkerProperties.HttpProperties(List.of())));
  }

  @Test
  void workerExecutesManualSetIfAndOnlyChosenBranch() throws Exception {
    Flyway.configure()
        .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
        .locations("classpath:db/migration")
        .load()
        .migrate();

    DriverManagerDataSource ds =
        new DriverManagerDataSource(
            postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());

    JdbcClient jdbcClient = JdbcClient.create(ds);
    jdbcClient
        .sql(
            "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users")
        .update();
    DataSourceTransactionManager txManager = new DataSourceTransactionManager(ds);
    WorkflowGraphJson graphJson = new WorkflowGraphJson();
    JsonMapCodec mapCodec = new JsonMapCodec();

    JdbcUserRepository userRepo = new JdbcUserRepository(jdbcClient);
    JdbcWorkspaceRepository wsRepo = new JdbcWorkspaceRepository(jdbcClient);
    JdbcWorkflowRepository wfRepo = new JdbcWorkflowRepository(jdbcClient, txManager, graphJson);
    JdbcRunRepository runRepo = new JdbcRunRepository(jdbcClient, txManager, graphJson, mapCodec);

    User alice =
        userRepo.create(
            new NewUser(EmailAddress.parse("worker-test@example.com"), "$argon2id$test", "Alice"));
    Membership ws =
        wsRepo.createWithOwner(
            new NewWorkspace("Worker WS", WorkspaceSlug.parse("worker-ws")), alice.id());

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
                    "Enrich",
                    Map.of("values", Map.of("qualified", true)),
                    new Position(100, 0)),
                new Node(
                    new NodeId("if1"),
                    NodeType.IF,
                    "High Score?",
                    Map.of("path", "score", "operator", "greaterThan", "value", 50),
                    new Position(200, 0)),
                new Node(
                    new NodeId("setA"),
                    NodeType.SET,
                    "High Branch",
                    Map.of("values", Map.of("route", "high")),
                    new Position(300, -50)),
                new Node(
                    new NodeId("setB"),
                    NodeType.SET,
                    "Low Branch",
                    Map.of("values", Map.of("route", "low")),
                    new Position(300, 50))),
            List.of(
                new Edge(new NodeId("m1"), "main", new NodeId("s1")),
                new Edge(new NodeId("s1"), "main", new NodeId("if1")),
                new Edge(new NodeId("if1"), "true", new NodeId("setA")),
                new Edge(new NodeId("if1"), "false", new NodeId("setB"))));

    Workflow wf =
        wfRepo.create(new NewWorkflow(ws.workspace().id(), "Branch Flow", graph, alice.id()));
    StartedRun started =
        runRepo.startManualRun(
            ws.workspace().id(), wf.id(), graph, Map.of("score", 95), alice.id());

    TimeZone previousTz = TimeZone.getDefault();
    ConfigurableApplicationContext ctx = null;
    try {
      ctx =
          WorkerApplication.start(
              "--spring.datasource.url=" + postgres.getJdbcUrl(),
              "--spring.datasource.username=" + postgres.getUsername(),
              "--spring.datasource.password=" + postgres.getPassword(),
              "--flowloom.worker.threads=2",
              "--flowloom.worker.poll-interval=50ms",
              "--flowloom.worker.lease=10s",
              "--flowloom.worker.heartbeat-interval=2s");

      Instant deadline = Instant.now().plusSeconds(15);
      WorkflowRunDetail detail = null;
      while (Instant.now().isBefore(deadline)) {
        detail = runRepo.findRun(ws.workspace().id(), wf.id(), started.id()).orElseThrow();
        if (detail.status() == RunStatus.SUCCEEDED || detail.status() == RunStatus.FAILED) {
          break;
        }
        Thread.sleep(50);
      }

      assertNotNull(detail);
      assertEquals(RunStatus.SUCCEEDED, detail.status());
      assertNotNull(detail.startedAt());
      assertNotNull(detail.finishedAt());

      List<NodeId> executedIds = detail.nodes().stream().map(NodeExecutionRecord::nodeId).toList();
      assertEquals(
          List.of(new NodeId("m1"), new NodeId("s1"), new NodeId("if1"), new NodeId("setA")),
          executedIds);
      assertTrue(
          detail.nodes().stream().allMatch(n -> n.status() == NodeExecutionStatus.SUCCEEDED));

      NodeExecutionRecord setARecord = detail.nodes().getLast();
      assertEquals("high", setARecord.output().get("route"));
      assertEquals(true, setARecord.output().get("qualified"));
    } finally {
      if (ctx != null) {
        ctx.close();
      }
      TimeZone.setDefault(previousTz);
    }
  }

  @Test
  void workerReaperFailsExhaustedExpiredJobWithoutRunningItAgain() throws Exception {
    Flyway.configure()
        .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
        .locations("classpath:db/migration")
        .load()
        .migrate();

    DriverManagerDataSource ds =
        new DriverManagerDataSource(
            postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());

    JdbcClient jdbcClient = JdbcClient.create(ds);
    jdbcClient
        .sql(
            "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users")
        .update();
    DataSourceTransactionManager txManager = new DataSourceTransactionManager(ds);
    WorkflowGraphJson graphJson = new WorkflowGraphJson();
    JsonMapCodec mapCodec = new JsonMapCodec();

    JdbcUserRepository userRepo = new JdbcUserRepository(jdbcClient);
    JdbcWorkspaceRepository wsRepo = new JdbcWorkspaceRepository(jdbcClient);
    JdbcWorkflowRepository wfRepo = new JdbcWorkflowRepository(jdbcClient, txManager, graphJson);
    JdbcRunRepository runRepo = new JdbcRunRepository(jdbcClient, txManager, graphJson, mapCodec);

    User alice =
        userRepo.create(
            new NewUser(EmailAddress.parse("reaper-test@example.com"), "$argon2id$test", "Alice"));
    Membership ws =
        wsRepo.createWithOwner(
            new NewWorkspace("Reaper WS", WorkspaceSlug.parse("reaper-ws")), alice.id());

    WorkflowGraph single =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("m1"),
                    NodeType.MANUAL_TRIGGER,
                    "Start",
                    Map.of(),
                    new Position(0, 0))),
            List.of());
    Workflow wf =
        wfRepo.create(new NewWorkflow(ws.workspace().id(), "Crash Flow", single, alice.id()));
    StartedRun started =
        runRepo.startManualRun(ws.workspace().id(), wf.id(), single, Map.of(), alice.id());

    // Simulate a job that crashed 3 times (attempts == max_attempts) and whose lease has expired.
    jdbcClient
        .sql(
            "UPDATE workflow_runs SET status = 'running', started_at = now() - interval '1 minute' WHERE id = :runId")
        .param("runId", started.id().value())
        .update();
    jdbcClient
        .sql(
            "UPDATE node_executions SET status = 'running', attempt = 3, started_at = now() - interval '1 minute' WHERE run_id = :runId")
        .param("runId", started.id().value())
        .update();
    jdbcClient
        .sql(
            "UPDATE jobs SET status = 'running', attempts = max_attempts, locked_by = 'dead-worker', locked_until = now() - interval '5 seconds' WHERE run_id = :runId")
        .param("runId", started.id().value())
        .update();

    TimeZone previousTz = TimeZone.getDefault();
    ConfigurableApplicationContext ctx = null;
    try {
      ctx =
          WorkerApplication.start(
              "--spring.datasource.url=" + postgres.getJdbcUrl(),
              "--spring.datasource.username=" + postgres.getUsername(),
              "--spring.datasource.password=" + postgres.getPassword(),
              "--flowloom.worker.threads=2",
              "--flowloom.worker.poll-interval=50ms",
              "--flowloom.worker.lease=10s",
              "--flowloom.worker.heartbeat-interval=2s",
              "--flowloom.worker.reaper-interval=200ms");

      Instant deadline = Instant.now().plusSeconds(10);
      WorkflowRunDetail detail = null;
      while (Instant.now().isBefore(deadline)) {
        detail = runRepo.findRun(ws.workspace().id(), wf.id(), started.id()).orElseThrow();
        if (detail.status() == RunStatus.FAILED || detail.status() == RunStatus.SUCCEEDED) {
          break;
        }
        Thread.sleep(50);
      }

      assertNotNull(detail);
      assertEquals(RunStatus.FAILED, detail.status());
      assertEquals("worker_lost", detail.errorCode());
      assertNotNull(detail.finishedAt());
      assertEquals(1, detail.nodes().size());
      assertEquals(NodeExecutionStatus.FAILED, detail.nodes().getFirst().status());
      assertEquals("worker_lost", detail.nodes().getFirst().errorCode());
      assertEquals(3, detail.nodes().getFirst().attempt());
    } finally {
      if (ctx != null) {
        ctx.close();
      }
      TimeZone.setDefault(previousTz);
    }
  }

  @Test
  void workerResolvesExpressionsAndFailsStepOnBadExpression() throws Exception {
    Flyway.configure()
        .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
        .locations("classpath:db/migration")
        .load()
        .migrate();

    DriverManagerDataSource ds =
        new DriverManagerDataSource(
            postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());

    JdbcClient jdbcClient = JdbcClient.create(ds);
    jdbcClient
        .sql(
            "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users")
        .update();
    DataSourceTransactionManager txManager = new DataSourceTransactionManager(ds);
    WorkflowGraphJson graphJson = new WorkflowGraphJson();
    JsonMapCodec mapCodec = new JsonMapCodec();

    JdbcUserRepository userRepo = new JdbcUserRepository(jdbcClient);
    JdbcWorkspaceRepository wsRepo = new JdbcWorkspaceRepository(jdbcClient);
    JdbcWorkflowRepository wfRepo = new JdbcWorkflowRepository(jdbcClient, txManager, graphJson);
    JdbcRunRepository runRepo = new JdbcRunRepository(jdbcClient, txManager, graphJson, mapCodec);

    User alice =
        userRepo.create(
            new NewUser(EmailAddress.parse("expr-test@example.com"), "$argon2id$test", "Alice"));
    Membership ws =
        wsRepo.createWithOwner(
            new NewWorkspace("Expr WS", WorkspaceSlug.parse("expr-ws")), alice.id());

    WorkflowGraph goodGraph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("wh1"),
                    NodeType.WEBHOOK_TRIGGER,
                    "Webhook",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("s1"),
                    NodeType.SET,
                    "Compute",
                    Map.of(
                        "values",
                        Map.of(
                            "greeting", "Hi {{ $json.body.name }}",
                            "double", "{{ $json.body.amount * 2 }}"),
                        "keepInput",
                        false),
                    new Position(200, 0))),
            List.of(new Edge(new NodeId("wh1"), "main", new NodeId("s1"))));

    WorkflowGraph badGraph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("wh1"),
                    NodeType.WEBHOOK_TRIGGER,
                    "Webhook",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("s1"),
                    NodeType.SET,
                    "Broken Set",
                    Map.of("values", Map.of("greeting", "{{ $json. }}"), "keepInput", false),
                    new Position(200, 0))),
            List.of(new Edge(new NodeId("wh1"), "main", new NodeId("s1"))));

    Workflow goodWf =
        wfRepo.create(
            new NewWorkflow(ws.workspace().id(), "Good Expr Flow", goodGraph, alice.id()));
    Workflow badWf =
        wfRepo.create(new NewWorkflow(ws.workspace().id(), "Bad Expr Flow", badGraph, alice.id()));

    Map<String, Object> webhookPayload =
        Map.of(
            "body", Map.of("name", "Dana", "amount", 250), "query", Map.of(), "headers", Map.of());
    StartedRun goodRun =
        runRepo.startWebhookRun(
            ws.workspace().id(),
            goodWf.id(),
            goodGraph,
            new NodeId("wh1"),
            webhookPayload,
            alice.id());
    StartedRun badRun =
        runRepo.startWebhookRun(
            ws.workspace().id(),
            badWf.id(),
            badGraph,
            new NodeId("wh1"),
            webhookPayload,
            alice.id());

    TimeZone previousTz = TimeZone.getDefault();
    ConfigurableApplicationContext ctx = null;
    try {
      ctx =
          WorkerApplication.start(
              "--spring.datasource.url=" + postgres.getJdbcUrl(),
              "--spring.datasource.username=" + postgres.getUsername(),
              "--spring.datasource.password=" + postgres.getPassword(),
              "--flowloom.worker.threads=2",
              "--flowloom.worker.poll-interval=50ms",
              "--flowloom.worker.lease=10s",
              "--flowloom.worker.heartbeat-interval=2s");

      Instant deadline = Instant.now().plusSeconds(15);
      WorkflowRunDetail goodDetail = null;
      WorkflowRunDetail badDetail = null;
      while (Instant.now().isBefore(deadline)) {
        goodDetail = runRepo.findRun(ws.workspace().id(), goodWf.id(), goodRun.id()).orElseThrow();
        badDetail = runRepo.findRun(ws.workspace().id(), badWf.id(), badRun.id()).orElseThrow();
        boolean goodDone =
            goodDetail.status() == RunStatus.SUCCEEDED || goodDetail.status() == RunStatus.FAILED;
        boolean badDone =
            badDetail.status() == RunStatus.SUCCEEDED || badDetail.status() == RunStatus.FAILED;
        if (goodDone && badDone) {
          break;
        }
        Thread.sleep(50);
      }

      assertNotNull(goodDetail);
      assertEquals(RunStatus.SUCCEEDED, goodDetail.status());
      NodeExecutionRecord setExec =
          goodDetail.nodes().stream()
              .filter(n -> n.nodeId().equals(new NodeId("s1")))
              .findFirst()
              .orElseThrow();
      assertEquals("Hi Dana", setExec.output().get("greeting"));
      assertEquals(500, ((Number) setExec.output().get("double")).intValue());

      assertNotNull(badDetail);
      assertEquals(RunStatus.FAILED, badDetail.status());
      assertEquals("expression_error", badDetail.errorCode());
      assertTrue(badDetail.errorMessage().contains("values.greeting"), badDetail.errorMessage());
      NodeExecutionRecord badSetExec =
          badDetail.nodes().stream()
              .filter(n -> n.nodeId().equals(new NodeId("s1")))
              .findFirst()
              .orElseThrow();
      assertEquals(NodeExecutionStatus.FAILED, badSetExec.status());
      assertEquals("expression_error", badSetExec.errorCode());
      assertEquals(1, badSetExec.attempt());
    } finally {
      if (ctx != null) {
        ctx.close();
      }
      TimeZone.setDefault(previousTz);
    }
  }
}
