package io.flowloom.worker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.sun.net.httpserver.HttpServer;
import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.GraphValidator;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.engine.run.RunStatus;
import io.flowloom.nodes.core.CoreNodes;
import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.persistence.identity.JdbcUserRepository;
import io.flowloom.persistence.run.JdbcJobQueue;
import io.flowloom.persistence.run.JdbcRunRepository;
import io.flowloom.persistence.run.JsonMapCodec;
import io.flowloom.persistence.webhook.JdbcWebhookRepository;
import io.flowloom.persistence.workflow.JdbcWorkflowRepository;
import io.flowloom.persistence.workflow.WorkflowGraphJson;
import io.flowloom.persistence.workspace.JdbcWorkspaceRepository;
import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.NewUser;
import io.flowloom.security.identity.User;
import io.flowloom.security.run.NodeExecutionRecord;
import io.flowloom.security.run.StartedRun;
import io.flowloom.security.run.WorkflowRunDetail;
import io.flowloom.security.webhook.CreatedWebhookEndpoint;
import io.flowloom.security.webhook.WebhookService;
import io.flowloom.security.workflow.NewWorkflow;
import io.flowloom.security.workflow.Workflow;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.NewWorkspace;
import io.flowloom.security.workspace.WorkspaceSlug;
import io.flowloom.worker.http.ApacheHttpTransport;
import io.flowloom.worker.http.JacksonJsonCodec;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

@Testcontainers
class Phase2ProofIntegrationTest {

  @Container
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @Test
  void webhookBranchingWorkflowSurvivesWorkerCrashMidHttpAndRunsFalseBranchWithoutHttp()
      throws Exception {
    Flyway.configure()
        .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
        .locations("classpath:db/migration")
        .load()
        .migrate();

    DriverManagerDataSource ds =
        new DriverManagerDataSource(
            postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
    JdbcClient jdbcClient = JdbcClient.create(ds);
    DataSourceTransactionManager txManager = new DataSourceTransactionManager(ds);
    ObjectMapper objectMapper = JsonMapper.builder().build();
    WorkflowGraphJson graphJson = new WorkflowGraphJson(objectMapper);
    JsonMapCodec mapCodec = new JsonMapCodec(objectMapper);

    JdbcUserRepository userRepo = new JdbcUserRepository(jdbcClient);
    JdbcWorkspaceRepository wsRepo = new JdbcWorkspaceRepository(jdbcClient);
    JdbcWorkflowRepository wfRepo = new JdbcWorkflowRepository(jdbcClient, txManager, graphJson);
    JdbcRunRepository runRepo = new JdbcRunRepository(jdbcClient, txManager, graphJson, mapCodec);
    JdbcJobQueue jobQueue = new JdbcJobQueue(jdbcClient, txManager, graphJson, mapCodec);
    JdbcWebhookRepository webhookRepo = new JdbcWebhookRepository(jdbcClient);
    WebhookService webhookService =
        new WebhookService(
            wsRepo, wfRepo, webhookRepo, runRepo, new GraphValidator(), new SecureRandom());

    AtomicInteger httpCallCount = new AtomicInteger(0);
    CountDownLatch firstCallArrived = new CountDownLatch(1);
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    int serverPort = server.getAddress().getPort();
    server.createContext(
        "/notify",
        exchange -> {
          int callNum = httpCallCount.incrementAndGet();
          if (callNum == 1) {
            firstCallArrived.countDown();
            try {
              Thread.sleep(3000);
            } catch (InterruptedException ignored) {
              Thread.currentThread().interrupt();
            }
          }
          byte[] resp = "{\"accepted\":true}".getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "application/json");
          exchange.sendResponseHeaders(200, resp.length);
          try (OutputStream os = exchange.getResponseBody()) {
            os.write(resp);
          }
        });
    server.start();

    try (ApacheHttpTransport transportA = new ApacheHttpTransport(List.of("127.0.0.1/32"));
        ApacheHttpTransport transportB = new ApacheHttpTransport(List.of("127.0.0.1/32"))) {
      User alice =
          userRepo.create(
              new NewUser(
                  EmailAddress.parse("phase2-proof@example.com"), "$argon2id$test", "Alice"));
      Membership ws =
          wsRepo.createWithOwner(
              new NewWorkspace("Phase2 WS", WorkspaceSlug.parse("phase2-ws")), alice.id());

      WorkflowGraph graph =
          new WorkflowGraph(
              List.of(
                  new Node(
                      new NodeId("hook1"),
                      NodeType.WEBHOOK_TRIGGER,
                      "Incoming Lead",
                      Map.of(),
                      new Position(0, 0)),
                  new Node(
                      new NodeId("set1"),
                      NodeType.SET,
                      "Tag",
                      Map.of("values", Map.of("source", "webhook")),
                      new Position(100, 0)),
                  new Node(
                      new NodeId("if1"),
                      NodeType.IF,
                      "Large Deal?",
                      Map.of("path", "body.amount", "operator", "greaterThan", "value", 100),
                      new Position(200, 0)),
                  new Node(
                      new NodeId("http1"),
                      NodeType.HTTP_REQUEST,
                      "Notify Sales",
                      Map.of(
                          "method",
                          "POST",
                          "url",
                          "http://127.0.0.1:" + serverPort + "/notify",
                          "body",
                          Map.of("event", "high_value"),
                          "timeoutMs",
                          5000),
                      new Position(300, -50)),
                  new Node(
                      new NodeId("low1"),
                      NodeType.SET,
                      "Low Path",
                      Map.of("values", Map.of("tier", "standard")),
                      new Position(300, 50))),
              List.of(
                  new Edge(new NodeId("hook1"), "main", new NodeId("set1")),
                  new Edge(new NodeId("set1"), "main", new NodeId("if1")),
                  new Edge(new NodeId("if1"), "true", new NodeId("http1")),
                  new Edge(new NodeId("if1"), "false", new NodeId("low1"))));

      Workflow wf =
          wfRepo.create(new NewWorkflow(ws.workspace().id(), "Deal Router", graph, alice.id()));
      CreatedWebhookEndpoint endpoint =
          webhookService.createOrRotate(alice.id(), ws.workspace().id(), wf.id(), "hook1");
      wfRepo.publish(ws.workspace().id(), wf.id(), wf.revision(), null, alice.id(), g -> List.of());

      // 1. High-value run (amount=250) with worker A crashing mid-HTTP request
      StartedRun highRun =
          webhookService.trigger(
              endpoint.token().value(),
              Map.of(
                  "body", Map.of("amount", 250, "secretField", "do-not-leak-in-outbox"),
                  "query", Map.of(),
                  "headers", Map.of("content-type", "application/json")));

      JacksonJsonCodec jsonCodec = new JacksonJsonCodec(objectMapper);
      WorkerRunner workerA =
          new WorkerRunner(
              jobQueue,
              CoreNodes.executors(),
              new WorkerProperties(
                  "worker-A",
                  1,
                  Duration.ofMillis(50),
                  Duration.ofSeconds(2),
                  Duration.ofMillis(500),
                  Duration.ofSeconds(10),
                  new WorkerProperties.HttpProperties(List.of("127.0.0.1/32"))),
              transportA,
              jsonCodec);
      workerA.start();

      // Wait until Worker A's HTTP call hits the server, then immediately kill Worker A!
      assertTrue(firstCallArrived.await(10, TimeUnit.SECONDS), "Worker A should reach HTTP server");
      workerA.killNow();

      // Start Worker B to reclaim after the 2s lease expires and finish the run.
      WorkerRunner workerB =
          new WorkerRunner(
              jobQueue,
              CoreNodes.executors(),
              new WorkerProperties(
                  "worker-B",
                  1,
                  Duration.ofMillis(100),
                  Duration.ofSeconds(10),
                  Duration.ofSeconds(2),
                  Duration.ofSeconds(10),
                  new WorkerProperties.HttpProperties(List.of("127.0.0.1/32"))),
              transportB,
              jsonCodec);
      workerB.start();

      try {
        WorkflowRunDetail highDetail =
            awaitTerminal(runRepo, ws.workspace().id(), wf.id(), highRun);
        assertEquals(RunStatus.SUCCEEDED, highDetail.status());
        assertEquals(2, httpCallCount.get(), "At-least-once delivery: server saw 2 HTTP attempts");

        List<NodeId> executedIds =
            highDetail.nodes().stream().map(NodeExecutionRecord::nodeId).toList();
        assertEquals(
            List.of(
                new NodeId("hook1"), new NodeId("set1"), new NodeId("if1"), new NodeId("http1")),
            executedIds);
        assertEquals(2, highDetail.nodes().getLast().attempt());

        // Verify outbox events exist in order and contain NO payload/input/output data
        List<String> eventTypes =
            jdbcClient
                .sql("SELECT event_type FROM outbox_events WHERE aggregate_id = :runId ORDER BY id")
                .param("runId", highRun.id().value())
                .query(String.class)
                .list();
        assertEquals("run.queued", eventTypes.getFirst());
        assertTrue(eventTypes.contains("run.started"));
        assertTrue(eventTypes.contains("node.started"));
        assertTrue(eventTypes.contains("node.succeeded"));
        assertEquals("run.succeeded", eventTypes.getLast());

        List<String> outboxPayloads =
            jdbcClient
                .sql(
                    "SELECT payload::text FROM outbox_events WHERE aggregate_id = :runId ORDER BY id")
                .param("runId", highRun.id().value())
                .query(String.class)
                .list();
        for (String payload : outboxPayloads) {
          assertFalse(payload.contains("do-not-leak-in-outbox"));
          assertFalse(payload.contains("high_value"));
        }

        // 2. Low-value run (amount=50) -> takes false branch, zero additional HTTP calls
        int callsBeforeLow = httpCallCount.get();
        StartedRun lowRun =
            webhookService.trigger(
                endpoint.token().value(),
                Map.of("body", Map.of("amount", 50), "query", Map.of(), "headers", Map.of()));
        WorkflowRunDetail lowDetail = awaitTerminal(runRepo, ws.workspace().id(), wf.id(), lowRun);
        assertEquals(RunStatus.SUCCEEDED, lowDetail.status());
        assertEquals(callsBeforeLow, httpCallCount.get());
        assertEquals(
            List.of(new NodeId("hook1"), new NodeId("set1"), new NodeId("if1"), new NodeId("low1")),
            lowDetail.nodes().stream().map(NodeExecutionRecord::nodeId).toList());
      } finally {
        workerB.stop();
      }
    } finally {
      server.stop(0);
    }
  }

  private static WorkflowRunDetail awaitTerminal(
      JdbcRunRepository runRepo,
      io.flowloom.security.workspace.WorkspaceId wsId,
      io.flowloom.security.workflow.WorkflowId wfId,
      StartedRun started)
      throws InterruptedException {
    Instant deadline = Instant.now().plusSeconds(20);
    WorkflowRunDetail detail = null;
    while (Instant.now().isBefore(deadline)) {
      detail = runRepo.findRun(wsId, wfId, started.id()).orElseThrow();
      if (detail.status() == RunStatus.SUCCEEDED || detail.status() == RunStatus.FAILED) {
        return detail;
      }
      Thread.sleep(100);
    }
    assertNotNull(detail);
    return detail;
  }
}
