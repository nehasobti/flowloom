package io.flowloom.persistence.run;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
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
class JdbcJobQueueTest {

  @Container
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  private static JdbcClient jdbcClient;
  private static JdbcUserRepository userRepository;
  private static JdbcWorkspaceRepository workspaceRepository;
  private static JdbcWorkflowRepository workflowRepository;
  private static JdbcRunRepository runRepository;
  private static JdbcJobQueue jobQueue;

  private User alice;
  private Membership ws;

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
    WorkflowGraphJson graphJson = new WorkflowGraphJson();
    JsonMapCodec mapCodec = new JsonMapCodec();

    userRepository = new JdbcUserRepository(jdbcClient);
    workspaceRepository = new JdbcWorkspaceRepository(jdbcClient);
    workflowRepository = new JdbcWorkflowRepository(jdbcClient, txManager, graphJson);
    runRepository = new JdbcRunRepository(jdbcClient, txManager, graphJson, mapCodec);
    jobQueue = new JdbcJobQueue(jdbcClient, txManager, graphJson, mapCodec);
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
    ws =
        workspaceRepository.createWithOwner(
            new NewWorkspace("Acme", WorkspaceSlug.parse("acme")), alice.id());
  }

  private Workflow createWorkflow(WorkflowGraph graph) {
    return workflowRepository.create(
        new NewWorkflow(ws.workspace().id(), "Test Flow", graph, alice.id()));
  }

  @Test
  void claimRespectsOrderAndSkipLockedPreventsDoubleClaim() throws Exception {
    WorkflowGraph twoStarts =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("m1"), NodeType.MANUAL_TRIGGER, "M1", Map.of(), new Position(0, 0)),
                new Node(
                    new NodeId("m2"),
                    NodeType.MANUAL_TRIGGER,
                    "M2",
                    Map.of(),
                    new Position(0, 100))),
            List.of());
    Workflow wf = createWorkflow(twoStarts);
    runRepository.startManualRun(ws.workspace().id(), wf.id(), twoStarts, Map.of(), alice.id());

    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch go = new CountDownLatch(1);
    try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
      Future<Optional<ClaimedJob>> f1 =
          pool.submit(() -> {
            ready.countDown();
            go.await();
            return jobQueue.claim("worker-1", Duration.ofSeconds(30));
          });
      Future<Optional<ClaimedJob>> f2 =
          pool.submit(() -> {
            ready.countDown();
            go.await();
            return jobQueue.claim("worker-2", Duration.ofSeconds(30));
          });
      ready.await();
      go.countDown();

      ClaimedJob j1 = f1.get().orElseThrow();
      ClaimedJob j2 = f2.get().orElseThrow();
      assertNotEquals(j1.jobId(), j2.jobId());
      assertTrue(jobQueue.claim("worker-3", Duration.ofSeconds(30)).isEmpty());
    }
  }

  @Test
  void crashTestExpiredLeaseReclaimedAndStaleWorkerFencedOut() {
    WorkflowGraph singleNode =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("m1"),
                    NodeType.MANUAL_TRIGGER,
                    "Start",
                    Map.of(),
                    new Position(0, 0))),
            List.of());
    Workflow wf = createWorkflow(singleNode);
    StartedRun run =
        runRepository.startManualRun(
            ws.workspace().id(), wf.id(), singleNode, Map.of("x", 1), alice.id());

    // Worker A claims and "crashes" (lease expires in the past)
    ClaimedJob claimedByA = jobQueue.claim("worker-A", Duration.ofSeconds(30)).orElseThrow();
    assertEquals(1, claimedByA.attempt());

    // Simulate lease expiry
    jdbcClient
        .sql("UPDATE jobs SET locked_until = now() - interval '5 seconds' WHERE id = :id")
        .param("id", claimedByA.jobId())
        .update();

    // Worker B re-claims with attempt = 2 and completes
    ClaimedJob claimedByB = jobQueue.claim("worker-B", Duration.ofSeconds(30)).orElseThrow();
    assertEquals(claimedByA.jobId(), claimedByB.jobId());
    assertEquals(2, claimedByB.attempt());
    assertTrue(jobQueue.heartbeat(claimedByB.jobId(), "worker-B", 2, Duration.ofSeconds(30)));
    assertFalse(jobQueue.heartbeat(claimedByA.jobId(), "worker-A", 1, Duration.ofSeconds(30)));

    assertEquals(
        CompletionOutcome.COMPLETED,
        jobQueue.completeSuccess(claimedByB, "main", Map.of("winner", "B")));

    // Stale worker A wakes up and tries to complete -> fenced out!
    assertEquals(
        CompletionOutcome.LOST_LEASE,
        jobQueue.completeSuccess(claimedByA, "main", Map.of("winner", "A")));

    WorkflowRunDetail detail =
        runRepository.findRun(ws.workspace().id(), wf.id(), run.id()).orElseThrow();
    assertEquals(RunStatus.SUCCEEDED, detail.status());
    assertNotNull(detail.finishedAt());
    assertEquals("B", detail.nodes().getFirst().output().get("winner"));
  }

  @Test
  void retryWithBackoffAndMaxAttemptsFailureCancelsOtherQueuedJobs() {
    WorkflowGraph twoStarts =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("m1"), NodeType.MANUAL_TRIGGER, "M1", Map.of(), new Position(0, 0)),
                new Node(
                    new NodeId("m2"),
                    NodeType.MANUAL_TRIGGER,
                    "M2",
                    Map.of(),
                    new Position(0, 100))),
            List.of());
    Workflow wf = createWorkflow(twoStarts);
    StartedRun run =
        runRepository.startManualRun(ws.workspace().id(), wf.id(), twoStarts, Map.of(), alice.id());

    // Claim first job (m1) and fail retryably twice (attempts 1 and 2)
    ClaimedJob attempt1 = jobQueue.claim("worker-1", Duration.ofSeconds(30)).orElseThrow();
    assertEquals(1, attempt1.attempt());
    assertEquals(
        CompletionOutcome.RETRIED,
        jobQueue.completeFailure(attempt1, "transient", "boom 1", true, Duration.ofSeconds(10)));

    // Make m1 immediately eligible again and ensure m1 is claimed before m2
    jdbcClient
        .sql("UPDATE jobs SET run_after = now() - interval '10 seconds' WHERE id = :id")
        .param("id", attempt1.jobId())
        .update();

    ClaimedJob attempt2 = jobQueue.claim("worker-1", Duration.ofSeconds(30)).orElseThrow();
    assertEquals(attempt1.jobId(), attempt2.jobId());
    assertEquals(2, attempt2.attempt());
    assertEquals(
        CompletionOutcome.RETRIED,
        jobQueue.completeFailure(attempt2, "transient", "boom 2", true, Duration.ZERO));

    jdbcClient
        .sql("UPDATE jobs SET run_after = now() - interval '10 seconds' WHERE id = :id")
        .param("id", attempt1.jobId())
        .update();

    // Third attempt hits max_attempts = 3 -> terminal failure
    ClaimedJob attempt3 = jobQueue.claim("worker-1", Duration.ofSeconds(30)).orElseThrow();
    assertEquals(3, attempt3.attempt());
    assertEquals(
        CompletionOutcome.FAILED,
        jobQueue.completeFailure(attempt3, "transient", "boom 3", true, Duration.ZERO));

    WorkflowRunDetail detail =
        runRepository.findRun(ws.workspace().id(), wf.id(), run.id()).orElseThrow();
    assertEquals(RunStatus.FAILED, detail.status());
    assertEquals("transient", detail.errorCode());
    assertNotNull(detail.finishedAt());
    assertEquals(2, detail.nodes().size());
    assertEquals(NodeExecutionStatus.FAILED, detail.nodes().get(0).status());
    assertEquals(NodeExecutionStatus.FAILED, detail.nodes().get(1).status());
    assertEquals("run_failed", detail.nodes().get(1).errorCode());

    // No claimable jobs remain
    assertTrue(jobQueue.claim("worker-1", Duration.ofSeconds(30)).isEmpty());
  }

  @Test
  void outputOverOneMiBFailsWithoutRetry() {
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
    Workflow wf = createWorkflow(single);
    StartedRun run =
        runRepository.startManualRun(ws.workspace().id(), wf.id(), single, Map.of(), alice.id());

    ClaimedJob claimed = jobQueue.claim("worker-1", Duration.ofSeconds(30)).orElseThrow();
    String huge = "x".repeat(JdbcJobQueue.MAX_OUTPUT_BYTES + 100);
    assertEquals(
        CompletionOutcome.FAILED, jobQueue.completeSuccess(claimed, "main", Map.of("big", huge)));

    WorkflowRunDetail detail =
        runRepository.findRun(ws.workspace().id(), wf.id(), run.id()).orElseThrow();
    assertEquals(RunStatus.FAILED, detail.status());
    assertEquals("output_too_large", detail.errorCode());
  }

  @Test
  void concurrentCompletionOfLastTwoBranchesSucceedsRunExactlyOnce() throws Exception {
    WorkflowGraph branching =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("m1"),
                    NodeType.MANUAL_TRIGGER,
                    "Start",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("b1"), NodeType.SET, "Branch 1", Map.of(), new Position(100, 0)),
                new Node(
                    new NodeId("b2"), NodeType.SET, "Branch 2", Map.of(), new Position(100, 100))),
            List.of(
                new Edge(new NodeId("m1"), "main", new NodeId("b1")),
                new Edge(new NodeId("m1"), "main", new NodeId("b2"))));
    Workflow wf = createWorkflow(branching);
    StartedRun run =
        runRepository.startManualRun(
            ws.workspace().id(), wf.id(), branching, Map.of("v", 1), alice.id());

    ClaimedJob startJob = jobQueue.claim("w0", Duration.ofSeconds(30)).orElseThrow();
    assertEquals(
        CompletionOutcome.COMPLETED, jobQueue.completeSuccess(startJob, "main", Map.of("v", 1)));

    ClaimedJob branchJob1 = jobQueue.claim("w1", Duration.ofSeconds(30)).orElseThrow();
    ClaimedJob branchJob2 = jobQueue.claim("w2", Duration.ofSeconds(30)).orElseThrow();

    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch go = new CountDownLatch(1);
    try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
      Future<CompletionOutcome> f1 =
          pool.submit(() -> {
            ready.countDown();
            go.await();
            return jobQueue.completeSuccess(branchJob1, "main", Map.of("branch", 1));
          });
      Future<CompletionOutcome> f2 =
          pool.submit(() -> {
            ready.countDown();
            go.await();
            return jobQueue.completeSuccess(branchJob2, "main", Map.of("branch", 2));
          });
      ready.await();
      go.countDown();

      assertEquals(CompletionOutcome.COMPLETED, f1.get());
      assertEquals(CompletionOutcome.COMPLETED, f2.get());
    }

    WorkflowRunDetail detail =
        runRepository.findRun(ws.workspace().id(), wf.id(), run.id()).orElseThrow();
    assertEquals(RunStatus.SUCCEEDED, detail.status());
    assertNotNull(detail.finishedAt());
    assertEquals(3, detail.nodes().size());
    assertTrue(detail.nodes().stream().allMatch(n -> n.status() == NodeExecutionStatus.SUCCEEDED));
  }

  @Test
  void exhaustedExpiredJobIsNotClaimedAndReaperFailsRunAndCancelsQueuedSiblings() {
    WorkflowGraph twoStarts =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("m1"), NodeType.MANUAL_TRIGGER, "M1", Map.of(), new Position(0, 0)),
                new Node(
                    new NodeId("m2"),
                    NodeType.MANUAL_TRIGGER,
                    "M2",
                    Map.of(),
                    new Position(0, 100))),
            List.of());
    Workflow wf = createWorkflow(twoStarts);
    StartedRun run =
        runRepository.startManualRun(ws.workspace().id(), wf.id(), twoStarts, Map.of(), alice.id());

    ClaimedJob claimed = jobQueue.claim("worker-dead", Duration.ofSeconds(30)).orElseThrow();
    // Simulate job having reached max_attempts (3) with an expired lease; m2 remains queued.
    jdbcClient
        .sql(
            "UPDATE jobs SET attempts = max_attempts, locked_until = now() - interval '5 seconds' WHERE id = :id")
        .param("id", claimed.jobId())
        .update();
    jdbcClient
        .sql("UPDATE node_executions SET attempt = 3 WHERE id = :id")
        .param("id", claimed.nodeExecutionId())
        .update();

    // Claiming should return m2 (queued), NOT the exhausted expired m1!
    ClaimedJob secondClaim = jobQueue.claim("worker-2", Duration.ofSeconds(30)).orElseThrow();
    assertNotEquals(claimed.jobId(), secondClaim.jobId());
    // Put m2 back to queued so we can verify the reaper cancels queued siblings.
    jdbcClient
        .sql(
            "UPDATE jobs SET status = 'queued', locked_by = NULL, locked_until = NULL, attempts = 0 WHERE id = :id")
        .param("id", secondClaim.jobId())
        .update();
    jdbcClient
        .sql("UPDATE node_executions SET status = 'queued', attempt = 0 WHERE id = :id")
        .param("id", secondClaim.nodeExecutionId())
        .update();

    // Verify claim does not return the exhausted expired m1 even when m2 is delayed.
    jdbcClient
        .sql("UPDATE jobs SET run_after = now() + interval '1 hour' WHERE id = :id")
        .param("id", secondClaim.jobId())
        .update();
    assertTrue(jobQueue.claim("worker-3", Duration.ofSeconds(30)).isEmpty());

    // Reaper fails exhausted m1, fails the run, and cancels queued m2.
    assertEquals(1, jobQueue.failExhaustedJobs());

    WorkflowRunDetail detail =
        runRepository.findRun(ws.workspace().id(), wf.id(), run.id()).orElseThrow();
    assertEquals(RunStatus.FAILED, detail.status());
    assertEquals("worker_lost", detail.errorCode());
    assertTrue(detail.errorMessage().contains("3 times"));
    assertNotNull(detail.finishedAt());

    assertEquals(NodeExecutionStatus.FAILED, detail.nodes().get(0).status());
    assertEquals("worker_lost", detail.nodes().get(0).errorCode());
    assertEquals(NodeExecutionStatus.FAILED, detail.nodes().get(1).status());
    assertEquals("run_failed", detail.nodes().get(1).errorCode());
  }

  @Test
  void parallelReapersFailExhaustedJobOnceAndIgnoreValidLeases() throws Exception {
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
    Workflow wf = createWorkflow(single);
    StartedRun activeRun =
        runRepository.startManualRun(ws.workspace().id(), wf.id(), single, Map.of(), alice.id());
    ClaimedJob activeJob = jobQueue.claim("worker-healthy", Duration.ofSeconds(60)).orElseThrow();
    jdbcClient
        .sql("UPDATE jobs SET attempts = max_attempts WHERE id = :id")
        .param("id", activeJob.jobId())
        .update();

    // Valid lease must NOT be reaped even when attempts == max_attempts.
    assertEquals(0, jobQueue.failExhaustedJobs());
    assertEquals(
        RunStatus.RUNNING,
        runRepository.findRun(ws.workspace().id(), wf.id(), activeRun.id()).orElseThrow().status());

    // Now expire the lease and run two reapers concurrently.
    jdbcClient
        .sql("UPDATE jobs SET locked_until = now() - interval '5 seconds' WHERE id = :id")
        .param("id", activeJob.jobId())
        .update();

    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch go = new CountDownLatch(1);
    try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
      Future<Integer> r1 =
          pool.submit(() -> {
            ready.countDown();
            go.await();
            return jobQueue.failExhaustedJobs();
          });
      Future<Integer> r2 =
          pool.submit(() -> {
            ready.countDown();
            go.await();
            return jobQueue.failExhaustedJobs();
          });
      ready.await();
      go.countDown();

      assertEquals(1, r1.get() + r2.get());
    }

    WorkflowRunDetail detail =
        runRepository.findRun(ws.workspace().id(), wf.id(), activeRun.id()).orElseThrow();
    assertEquals(RunStatus.FAILED, detail.status());
    assertEquals("worker_lost", detail.errorCode());
  }

  @Test
  void outboxEventsRecordedForSuccessAndFailureWithoutPayloadData() {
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
    Workflow wf = createWorkflow(single);

    // 1. Success path
    StartedRun okRun =
        runRepository.startManualRun(
            ws.workspace().id(),
            wf.id(),
            single,
            Map.of("secretInput", "top-secret-in"),
            alice.id());
    ClaimedJob okJob = jobQueue.claim("worker-outbox", Duration.ofSeconds(30)).orElseThrow();
    jobQueue.completeSuccess(okJob, "main", Map.of("secretOutput", "top-secret-out"));

    List<String> okTypes =
        jdbcClient
            .sql("SELECT event_type FROM outbox_events WHERE aggregate_id = :id ORDER BY id")
            .param("id", okRun.id().value())
            .query(String.class)
            .list();
    assertEquals(
        List.of("run.queued", "run.started", "node.started", "node.succeeded", "run.succeeded"),
        okTypes);

    List<String> okPayloads =
        jdbcClient
            .sql("SELECT payload::text FROM outbox_events WHERE aggregate_id = :id ORDER BY id")
            .param("id", okRun.id().value())
            .query(String.class)
            .list();
    for (String payload : okPayloads) {
      assertTrue(!payload.contains("top-secret-in"), "Outbox leaked input: " + payload);
      assertTrue(!payload.contains("top-secret-out"), "Outbox leaked output: " + payload);
    }

    // 2. Failure path (non-retryable)
    StartedRun failRun =
        runRepository.startManualRun(
            ws.workspace().id(), wf.id(), single, Map.of("secretInput", "fail-secret"), alice.id());
    ClaimedJob failJob = jobQueue.claim("worker-outbox", Duration.ofSeconds(30)).orElseThrow();
    jobQueue.completeFailure(failJob, "bad_config", "Bad config", false);

    List<String> failTypes =
        jdbcClient
            .sql("SELECT event_type FROM outbox_events WHERE aggregate_id = :id ORDER BY id")
            .param("id", failRun.id().value())
            .query(String.class)
            .list();
    assertEquals(
        List.of("run.queued", "run.started", "node.started", "node.failed", "run.failed"),
        failTypes);

    List<String> failPayloads =
        jdbcClient
            .sql("SELECT payload::text FROM outbox_events WHERE aggregate_id = :id ORDER BY id")
            .param("id", failRun.id().value())
            .query(String.class)
            .list();
    for (String payload : failPayloads) {
      assertTrue(!payload.contains("fail-secret"), "Outbox leaked input: " + payload);
    }
  }

  @Test
  void loadContextReturnsSucceededNodeOutputsTriggerOutputAndRunMetadata() {
    WorkflowGraph graph =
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
                    "Step One",
                    Map.of("values", Map.of("tag", "vip")),
                    new Position(100, 0)),
                new Node(
                    new NodeId("s2"),
                    NodeType.SET,
                    "Step Two",
                    Map.of("values", Map.of("done", true)),
                    new Position(200, 0))),
            List.of(
                new Edge(new NodeId("wh1"), "main", new NodeId("s1")),
                new Edge(new NodeId("s1"), "main", new NodeId("s2"))));
    Workflow wf = createWorkflow(graph);

    // Start an unrelated run first and finish its queued step so outputs never bleed across runs.
    StartedRun otherRun =
        runRepository.startWebhookRun(
            ws.workspace().id(),
            wf.id(),
            graph,
            new NodeId("wh1"),
            Map.of("body", Map.of("name", "Other")),
            alice.id());
    ClaimedJob otherTrigger = jobQueue.claim("worker-1", Duration.ofSeconds(30)).orElseThrow();
    assertEquals(otherRun.id().value(), otherTrigger.runId());
    jobQueue.completeSuccess(otherTrigger, "main", Map.of("body", Map.of("name", "Other")));
    ClaimedJob otherS1 = jobQueue.claim("worker-1", Duration.ofSeconds(30)).orElseThrow();
    assertEquals(otherRun.id().value(), otherS1.runId());
    jobQueue.completeFailure(otherS1, "stop", "stop other run", false);

    // Start the target run.
    StartedRun targetRun =
        runRepository.startWebhookRun(
            ws.workspace().id(),
            wf.id(),
            graph,
            new NodeId("wh1"),
            Map.of("body", Map.of("name", "Dana", "amount", 250L)),
            alice.id());

    ClaimedJob claimed = jobQueue.claim("worker-1", Duration.ofSeconds(30)).orElseThrow();
    assertEquals(targetRun.id().value(), claimed.runId());
    assertEquals(new NodeId("wh1"), claimed.nodeId());

    // At the trigger itself, no prior node has succeeded yet.
    LoadedJobContext triggerCtx = jobQueue.loadContext(claimed);
    assertEquals(targetRun.id().value(), triggerCtx.runId());
    assertNotNull(triggerCtx.runStartedAt());
    assertEquals(Map.of(), triggerCtx.nodeOutputs());
    assertEquals(Map.of(), triggerCtx.triggerOutput());

    Map<String, Object> webhookOutput = Map.of("body", Map.of("name", "Dana", "amount", 250L));
    jobQueue.completeSuccess(claimed, "main", webhookOutput);

    // Claim s1 ("Step One")
    ClaimedJob s1Job = jobQueue.claim("worker-1", Duration.ofSeconds(30)).orElseThrow();
    assertEquals(new NodeId("s1"), s1Job.nodeId());
    LoadedJobContext s1Ctx = jobQueue.loadContext(s1Job);
    assertEquals(targetRun.id().value(), s1Ctx.runId());
    assertEquals(webhookOutput, s1Ctx.triggerOutput());
    assertEquals(Map.of("Webhook", webhookOutput), s1Ctx.nodeOutputs());

    Map<String, Object> s1Output =
        Map.of("body", Map.of("name", "Dana", "amount", 250L), "tag", "vip");
    jobQueue.completeSuccess(s1Job, "main", s1Output);

    // Claim s2 ("Step Two")
    ClaimedJob s2Job = jobQueue.claim("worker-1", Duration.ofSeconds(30)).orElseThrow();
    assertEquals(new NodeId("s2"), s2Job.nodeId());
    LoadedJobContext s2Ctx = jobQueue.loadContext(s2Job);
    assertEquals(targetRun.id().value(), s2Ctx.runId());
    assertNotNull(s2Ctx.runStartedAt());
    assertEquals(webhookOutput, s2Ctx.triggerOutput());
    assertEquals(2, s2Ctx.nodeOutputs().size());
    assertEquals(webhookOutput, s2Ctx.nodeOutputs().get("Webhook"));
    assertEquals(s1Output, s2Ctx.nodeOutputs().get("Step One"));
  }
}
