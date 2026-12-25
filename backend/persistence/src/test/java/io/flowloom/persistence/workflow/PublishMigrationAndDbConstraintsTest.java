package io.flowloom.persistence.workflow;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.persistence.identity.JdbcUserRepository;
import io.flowloom.persistence.run.JdbcRunRepository;
import io.flowloom.persistence.run.JsonMapCodec;
import io.flowloom.persistence.webhook.JdbcWebhookRepository;
import io.flowloom.persistence.workspace.JdbcWorkspaceRepository;
import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.NewUser;
import io.flowloom.security.identity.User;
import io.flowloom.security.token.OpaqueToken;
import io.flowloom.security.token.TokenHash;
import io.flowloom.security.workflow.NewWorkflow;
import io.flowloom.security.workflow.PublishWorkflowResult;
import io.flowloom.security.workflow.Workflow;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.NewWorkspace;
import io.flowloom.security.workspace.WorkspaceSlug;
import java.security.SecureRandom;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@Testcontainers
class PublishMigrationAndDbConstraintsTest {

  @Container
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @Test
  void migrationV8OverExistingDataImmutabilityConcurrencyAndCascadeDeletes() throws Exception {
    // 1. Migrate to V7 and seed workflows, normal runs, step tests, and webhooks.
    Flyway.configure()
        .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
        .locations("classpath:db/migration")
        .target("7")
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

    JdbcUserRepository userRepo = new JdbcUserRepository(jdbcClient);
    JdbcWorkspaceRepository wsRepo = new JdbcWorkspaceRepository(jdbcClient);
    JdbcWorkflowRepository wfRepo = new JdbcWorkflowRepository(jdbcClient, txManager, graphJson);
    JdbcRunRepository runRepo = new JdbcRunRepository(jdbcClient, txManager, graphJson, mapCodec);
    JdbcWebhookRepository hookRepo = new JdbcWebhookRepository(jdbcClient, graphJson);

    User alice =
        userRepo.create(
            new NewUser(EmailAddress.parse("alice@example.com"), "$argon2id$test", "Alice"));
    Membership ws =
        wsRepo.createWithOwner(new NewWorkspace("Acme", WorkspaceSlug.parse("acme")), alice.id());

    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("w1"),
                    NodeType.WEBHOOK_TRIGGER,
                    "Hook",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("s1"),
                    NodeType.SET,
                    "Tag",
                    Map.of("values", Map.of("a", 1, "b", 2)),
                    new Position(200, 0))),
            List.of(new Edge(new NodeId("w1"), "main", new NodeId("s1"))));

    // Insert pre-V8 workflow, manual run, step test, and webhook directly
    UUID preV8WfId =
        jdbcClient
            .sql(
                """
                INSERT INTO workflows (workspace_id, name, draft_graph, created_by)
                VALUES (:ws, 'Pre-V8 Flow', CAST(:g AS jsonb), :u)
                RETURNING id
                """)
            .param("ws", ws.workspace().id().value())
            .param("g", graphJson.toJson(graph))
            .param("u", alice.id().value())
            .query(UUID.class)
            .single();

    jdbcClient
        .sql(
            """
            INSERT INTO workflow_runs (workspace_id, workflow_id, status, graph, trigger_type, trigger_payload, created_by)
            VALUES (:ws, :wf, 'succeeded', CAST(:g AS jsonb), 'manual', '{}'::jsonb, :u)
            """)
        .param("ws", ws.workspace().id().value())
        .param("wf", preV8WfId)
        .param("g", graphJson.toJson(graph))
        .param("u", alice.id().value())
        .update();

    jdbcClient
        .sql(
            """
            INSERT INTO workflow_runs (workspace_id, workflow_id, status, graph, trigger_type, trigger_payload, created_by)
            VALUES (:ws, :wf, 'succeeded', CAST(:g AS jsonb), 'step_test', '{}'::jsonb, :u)
            """)
        .param("ws", ws.workspace().id().value())
        .param("wf", preV8WfId)
        .param("g", graphJson.toJson(graph))
        .param("u", alice.id().value())
        .update();

    hookRepo.upsert(
        new io.flowloom.security.workflow.WorkflowId(preV8WfId),
        new NodeId("w1"),
        TokenHash.sha256(OpaqueToken.generate(new SecureRandom())),
        alice.id());

    // 2. Apply V8 on top of existing data
    Flyway.configure()
        .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
        .locations("classpath:db/migration")
        .load()
        .migrate();

    Workflow preV8Loaded =
        wfRepo
            .find(ws.workspace().id(), new io.flowloom.security.workflow.WorkflowId(preV8WfId))
            .orElseThrow();
    assertNull(preV8Loaded.published());

    // 3. Two concurrent publishes on the same draft -> 1 Published (v1), 1 NothingToPublish
    ExecutorService pool = Executors.newFixedThreadPool(2);
    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch go = new CountDownLatch(1);
    try {
      Future<PublishWorkflowResult> f1 =
          pool.submit(() -> {
            ready.countDown();
            go.await();
            return wfRepo.publish(
                ws.workspace().id(), preV8Loaded.id(), 1L, "v1", alice.id(), g -> List.of());
          });
      Future<PublishWorkflowResult> f2 =
          pool.submit(() -> {
            ready.countDown();
            go.await();
            return wfRepo.publish(
                ws.workspace().id(), preV8Loaded.id(), 1L, "v1-dup", alice.id(), g -> List.of());
          });
      ready.await();
      go.countDown();
      PublishWorkflowResult r1 = f1.get();
      PublishWorkflowResult r2 = f2.get();
      long publishedCount =
          List.of(r1, r2).stream()
              .filter(r -> r instanceof PublishWorkflowResult.Published)
              .count();
      long nothingCount =
          List.of(r1, r2).stream()
              .filter(r -> r instanceof PublishWorkflowResult.NothingToPublish)
              .count();
      assertEquals(1, publishedCount);
      assertEquals(1, nothingCount);
    } finally {
      pool.shutdownNow();
    }

    UUID versionId =
        jdbcClient
            .sql("SELECT id FROM workflow_versions WHERE workflow_id = :wf AND version_number = 1")
            .param("wf", preV8WfId)
            .query(UUID.class)
            .single();
    assertNotNull(versionId);

    // 4. UPDATE of a row in workflow_versions MUST be refused by PostgreSQL
    assertThrows(
        DataIntegrityViolationException.class,
        () ->
            jdbcClient
                .sql("UPDATE workflow_versions SET message = 'tampered' WHERE id = :id")
                .param("id", versionId)
                .update());

    // 5. Key order in JSON does not count as unpublished change; moving a step DOES
    WorkflowGraph reorderedKeys =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("w1"),
                    NodeType.WEBHOOK_TRIGGER,
                    "Hook",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("s1"),
                    NodeType.SET,
                    "Tag",
                    Map.of("values", Map.of("b", 2, "a", 1)),
                    new Position(200, 0))),
            List.of(new Edge(new NodeId("w1"), "main", new NodeId("s1"))));
    wfRepo.saveDraft(ws.workspace().id(), preV8Loaded.id(), "Pre-V8 Flow", reorderedKeys, 1L);
    Workflow afterKeyReorder = wfRepo.find(ws.workspace().id(), preV8Loaded.id()).orElseThrow();
    assertFalse(afterKeyReorder.published().hasUnpublishedChanges());

    WorkflowGraph movedNode =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("w1"),
                    NodeType.WEBHOOK_TRIGGER,
                    "Hook",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("s1"),
                    NodeType.SET,
                    "Tag",
                    Map.of("values", Map.of("a", 1, "b", 2)),
                    new Position(260, 40))),
            List.of(new Edge(new NodeId("w1"), "main", new NodeId("s1"))));
    wfRepo.saveDraft(ws.workspace().id(), preV8Loaded.id(), "Pre-V8 Flow", movedNode, 2L);
    Workflow afterMove = wfRepo.find(ws.workspace().id(), preV8Loaded.id()).orElseThrow();
    assertTrue(afterMove.published().hasUnpublishedChanges());

    // 6. Start a live webhook run referencing version 1, then delete workflow and workspace cleanly
    runRepo.startLiveWebhookRun(
        ws.workspace().id(),
        preV8Loaded.id(),
        versionId,
        graph,
        new NodeId("w1"),
        Map.of("body", Map.of("ok", true)),
        alice.id());

    int deletedWf =
        jdbcClient.sql("DELETE FROM workflows WHERE id = :id").param("id", preV8WfId).update();
    assertEquals(1, deletedWf);

    // Also test deleting an entire workspace with a published workflow + live run
    Workflow second =
        wfRepo.create(new NewWorkflow(ws.workspace().id(), "Second", graph, alice.id()));
    PublishWorkflowResult pub2 =
        wfRepo.publish(ws.workspace().id(), second.id(), 1L, "v1", alice.id(), g -> List.of());
    UUID v2Id = assertInstanceOf(PublishWorkflowResult.Published.class, pub2).version().id();
    runRepo.startLiveWebhookRun(
        ws.workspace().id(),
        second.id(),
        v2Id,
        graph,
        new NodeId("w1"),
        Map.of("body", Map.of()),
        alice.id());

    int deletedWs =
        jdbcClient
            .sql("DELETE FROM workspaces WHERE id = :id")
            .param("id", ws.workspace().id().value())
            .update();
    assertEquals(1, deletedWs);
  }
}
