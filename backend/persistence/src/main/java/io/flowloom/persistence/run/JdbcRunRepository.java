package io.flowloom.persistence.run;

import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.engine.run.NodeExecutionStatus;
import io.flowloom.engine.run.RunPlanner;
import io.flowloom.engine.run.RunStatus;
import io.flowloom.engine.run.RunTriggerType;
import io.flowloom.persistence.workflow.WorkflowGraphJson;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.run.NodeExecutionRecord;
import io.flowloom.security.run.RunId;
import io.flowloom.security.run.RunRepository;
import io.flowloom.security.run.StartedRun;
import io.flowloom.security.run.WorkflowRunDetail;
import io.flowloom.security.run.WorkflowRunSummary;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workspace.WorkspaceId;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

public final class JdbcRunRepository implements RunRepository {

  private static final int DEFAULT_MAX_ATTEMPTS = 3;
  private static final int STEP_TEST_MAX_ATTEMPTS = 1;

  private static final String INSERT_RUN_SQL =
      """
      INSERT INTO workflow_runs (
        workspace_id, workflow_id, status, graph, trigger_type, trigger_payload,
        source_run_id, workflow_version_id, created_by
      )
      VALUES (
        :workspaceId, :workflowId, 'queued', CAST(:graph AS jsonb), :triggerType,
        CAST(:payload AS jsonb), :sourceRunId, :workflowVersionId, :createdBy
      )
      RETURNING id
      """;

  private static final String INSERT_NODE_EXECUTION_SQL =
      """
      INSERT INTO node_executions (run_id, node_id, status, input)
      VALUES (:runId, :nodeId, 'queued', CAST(:input AS jsonb))
      RETURNING id
      """;

  private static final String INSERT_JOB_SQL =
      """
      INSERT INTO jobs (run_id, node_execution_id, status, max_attempts)
      VALUES (:runId, :nodeExecutionId, 'queued', :maxAttempts)
      """;

  private static final String LIST_BY_WORKFLOW_SQL =
      """
      SELECT r.id, r.status, r.created_at, r.started_at, r.finished_at, v.version_number
      FROM workflow_runs r
      LEFT JOIN workflow_versions v ON v.id = r.workflow_version_id
      WHERE r.workspace_id = :workspaceId
        AND r.workflow_id = :workflowId
        AND r.trigger_type <> 'step_test'
      ORDER BY r.created_at DESC, r.id DESC
      LIMIT :limit
      """;

  private static final String EXISTS_NORMAL_RUN_SQL =
      """
      SELECT EXISTS (
        SELECT 1
        FROM workflow_runs
        WHERE workspace_id = :workspaceId
          AND workflow_id = :workflowId
          AND id = :runId
          AND trigger_type <> 'step_test'
      )
      """;

  private static final String FIND_RUN_SQL =
      """
      SELECT r.id, r.workflow_id, r.status, r.graph, r.trigger_type, r.trigger_payload,
             r.created_at, r.started_at, r.finished_at, r.error_code, r.error_message,
             v.version_number
      FROM workflow_runs r
      LEFT JOIN workflow_versions v ON v.id = r.workflow_version_id
      WHERE r.workspace_id = :workspaceId AND r.workflow_id = :workflowId AND r.id = :runId
      """;

  private static final String FIND_NODE_EXECUTIONS_SQL =
      """
      SELECT node_id, status, attempt, input, output, output_port,
             error_code, error_message, started_at, finished_at
      FROM node_executions
      WHERE run_id = :runId
      """;

  private final JdbcClient jdbcClient;
  private final TransactionTemplate transactionTemplate;
  private final WorkflowGraphJson graphJson;
  private final JsonMapCodec mapCodec;
  private final OutboxWriter outboxWriter;

  public JdbcRunRepository(
      JdbcClient jdbcClient,
      PlatformTransactionManager transactionManager,
      WorkflowGraphJson graphJson,
      JsonMapCodec mapCodec) {
    this.jdbcClient = Objects.requireNonNull(jdbcClient, "jdbcClient must not be null");
    this.transactionTemplate =
        new TransactionTemplate(
            Objects.requireNonNull(transactionManager, "transactionManager must not be null"));
    this.graphJson = Objects.requireNonNull(graphJson, "graphJson must not be null");
    this.mapCodec = Objects.requireNonNull(mapCodec, "mapCodec must not be null");
    this.outboxWriter = new OutboxWriter(this.jdbcClient, this.mapCodec);
  }

  @Override
  public StartedRun startManualRun(
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      WorkflowGraph graph,
      Map<String, Object> triggerPayload,
      UserId createdBy) {
    return startRun(
        workspaceId,
        workflowId,
        graph,
        RunTriggerType.MANUAL,
        RunPlanner.startNodes(graph),
        triggerPayload,
        null,
        null,
        DEFAULT_MAX_ATTEMPTS,
        createdBy);
  }

  @Override
  public StartedRun startWebhookRun(
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      WorkflowGraph graph,
      NodeId triggerNodeId,
      Map<String, Object> triggerPayload,
      UserId createdBy) {
    Objects.requireNonNull(triggerNodeId, "triggerNodeId must not be null");
    return startRun(
        workspaceId,
        workflowId,
        graph,
        RunTriggerType.WEBHOOK,
        List.of(triggerNodeId),
        triggerPayload,
        null,
        null,
        DEFAULT_MAX_ATTEMPTS,
        createdBy);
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
    Objects.requireNonNull(workflowVersionId, "workflowVersionId must not be null");
    Objects.requireNonNull(triggerNodeId, "triggerNodeId must not be null");
    return startRun(
        workspaceId,
        workflowId,
        graph,
        RunTriggerType.WEBHOOK,
        List.of(triggerNodeId),
        triggerPayload,
        null,
        workflowVersionId,
        DEFAULT_MAX_ATTEMPTS,
        createdBy);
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
    Objects.requireNonNull(targetNodeId, "targetNodeId must not be null");
    return startRun(
        workspaceId,
        workflowId,
        graph,
        RunTriggerType.STEP_TEST,
        List.of(targetNodeId),
        input,
        sourceRunId,
        null,
        STEP_TEST_MAX_ATTEMPTS,
        createdBy);
  }

  @Override
  public boolean existsNormalRun(WorkspaceId workspaceId, WorkflowId workflowId, RunId runId) {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(runId, "runId must not be null");
    Boolean exists =
        jdbcClient
            .sql(EXISTS_NORMAL_RUN_SQL)
            .param("workspaceId", workspaceId.value())
            .param("workflowId", workflowId.value())
            .param("runId", runId.value())
            .query(Boolean.class)
            .single();
    return Boolean.TRUE.equals(exists);
  }

  private StartedRun startRun(
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      WorkflowGraph graph,
      RunTriggerType triggerType,
      List<NodeId> startNodes,
      Map<String, Object> triggerPayload,
      RunId sourceRunId,
      UUID workflowVersionId,
      int maxAttempts,
      UserId createdBy) {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(graph, "graph must not be null");
    Objects.requireNonNull(triggerType, "triggerType must not be null");
    Objects.requireNonNull(triggerPayload, "triggerPayload must not be null");
    Objects.requireNonNull(createdBy, "createdBy must not be null");

    String graphString = graphJson.toJson(graph);
    String payloadString = mapCodec.toJson(triggerPayload);

    UUID runId =
        transactionTemplate.execute(status -> {
          UUID createdRunId =
              jdbcClient
                  .sql(INSERT_RUN_SQL)
                  .param("workspaceId", workspaceId.value())
                  .param("workflowId", workflowId.value())
                  .param("graph", graphString)
                  .param("triggerType", triggerType.databaseValue())
                  .param("payload", payloadString)
                  .param(
                      "sourceRunId", sourceRunId == null ? null : sourceRunId.value(), Types.OTHER)
                  .param("workflowVersionId", workflowVersionId, Types.OTHER)
                  .param("createdBy", createdBy.value())
                  .query(UUID.class)
                  .single();

          for (NodeId nodeId : startNodes) {
            UUID nodeExecId =
                jdbcClient
                    .sql(INSERT_NODE_EXECUTION_SQL)
                    .param("runId", createdRunId)
                    .param("nodeId", nodeId.value())
                    .param("input", payloadString)
                    .query(UUID.class)
                    .single();

            jdbcClient
                .sql(INSERT_JOB_SQL)
                .param("runId", createdRunId)
                .param("nodeExecutionId", nodeExecId)
                .param("maxAttempts", maxAttempts)
                .update();
          }

          outboxWriter.writeRunEvent(createdRunId, "run.queued", "queued", null);
          return createdRunId;
        });

    return new StartedRun(new RunId(runId), RunStatus.QUEUED);
  }

  @Override
  public List<WorkflowRunSummary> listByWorkflow(
      WorkspaceId workspaceId, WorkflowId workflowId, int limit) {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");

    return jdbcClient
        .sql(LIST_BY_WORKFLOW_SQL)
        .param("workspaceId", workspaceId.value())
        .param("workflowId", workflowId.value())
        .param("limit", limit)
        .query(JdbcRunRepository::mapSummary)
        .list();
  }

  @Override
  public Optional<WorkflowRunDetail> findRun(
      WorkspaceId workspaceId, WorkflowId workflowId, RunId runId) {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(runId, "runId must not be null");

    Optional<RunRow> maybeRun =
        jdbcClient
            .sql(FIND_RUN_SQL)
            .param("workspaceId", workspaceId.value())
            .param("workflowId", workflowId.value())
            .param("runId", runId.value())
            .query(this::mapRunRow)
            .optional();

    if (maybeRun.isEmpty()) {
      return Optional.empty();
    }

    RunRow run = maybeRun.get();
    List<NodeExecRow> execRows =
        jdbcClient
            .sql(FIND_NODE_EXECUTIONS_SQL)
            .param("runId", run.id().value())
            .query(this::mapNodeExecRow)
            .list();

    Map<NodeId, NodeExecRow> byNodeId = new LinkedHashMap<>();
    for (NodeExecRow row : execRows) {
      byNodeId.put(row.nodeId(), row);
    }

    // Order scheduled nodes in the graph's node declaration order.
    List<NodeExecutionRecord> orderedNodes = new ArrayList<>(byNodeId.size());
    for (Node node : run.graph().nodes()) {
      NodeExecRow exec = byNodeId.get(node.id());
      if (exec != null) {
        orderedNodes.add(
            new NodeExecutionRecord(
                node.id(),
                node.name(),
                node.type(),
                exec.status(),
                exec.attempt(),
                exec.input(),
                exec.output(),
                exec.outputPort(),
                exec.errorCode(),
                exec.errorMessage(),
                exec.startedAt(),
                exec.finishedAt()));
      }
    }

    return Optional.of(
        new WorkflowRunDetail(
            run.id(),
            run.workflowId(),
            run.status(),
            run.triggerType(),
            run.versionNumber(),
            run.payload(),
            run.createdAt(),
            run.startedAt(),
            run.finishedAt(),
            run.errorCode(),
            run.errorMessage(),
            orderedNodes));
  }

  private static WorkflowRunSummary mapSummary(ResultSet rs, int rowNum) throws SQLException {
    return new WorkflowRunSummary(
        new RunId(rs.getObject("id", UUID.class)),
        RunStatus.fromDatabase(rs.getString("status")),
        toInstant(rs.getObject("created_at", OffsetDateTime.class)),
        toInstant(rs.getObject("started_at", OffsetDateTime.class)),
        toInstant(rs.getObject("finished_at", OffsetDateTime.class)),
        rs.getObject("version_number", Integer.class));
  }

  private RunRow mapRunRow(ResultSet rs, int rowNum) throws SQLException {
    return new RunRow(
        new RunId(rs.getObject("id", UUID.class)),
        new WorkflowId(rs.getObject("workflow_id", UUID.class)),
        RunStatus.fromDatabase(rs.getString("status")),
        graphJson.fromJson(rs.getString("graph")),
        rs.getString("trigger_type"),
        rs.getObject("version_number", Integer.class),
        mapCodec.fromJson(rs.getString("trigger_payload")),
        toInstant(rs.getObject("created_at", OffsetDateTime.class)),
        toInstant(rs.getObject("started_at", OffsetDateTime.class)),
        toInstant(rs.getObject("finished_at", OffsetDateTime.class)),
        rs.getString("error_code"),
        rs.getString("error_message"));
  }

  private NodeExecRow mapNodeExecRow(ResultSet rs, int rowNum) throws SQLException {
    return new NodeExecRow(
        new NodeId(rs.getString("node_id")),
        NodeExecutionStatus.fromDatabase(rs.getString("status")),
        rs.getInt("attempt"),
        mapCodec.fromJson(rs.getString("input")),
        mapCodec.fromJson(rs.getString("output")),
        rs.getString("output_port"),
        rs.getString("error_code"),
        rs.getString("error_message"),
        toInstant(rs.getObject("started_at", OffsetDateTime.class)),
        toInstant(rs.getObject("finished_at", OffsetDateTime.class)));
  }

  private static Instant toInstant(OffsetDateTime odt) {
    return odt == null ? null : odt.toInstant();
  }

  private record RunRow(
      RunId id,
      WorkflowId workflowId,
      RunStatus status,
      WorkflowGraph graph,
      String triggerType,
      Integer versionNumber,
      Map<String, Object> payload,
      Instant createdAt,
      Instant startedAt,
      Instant finishedAt,
      String errorCode,
      String errorMessage) {}

  private record NodeExecRow(
      NodeId nodeId,
      NodeExecutionStatus status,
      int attempt,
      Map<String, Object> input,
      Map<String, Object> output,
      String outputPort,
      String errorCode,
      String errorMessage,
      Instant startedAt,
      Instant finishedAt) {}
}
