package io.flowloom.persistence.run;

import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.engine.run.RunPlanner;
import io.flowloom.engine.run.RunTriggerType;
import io.flowloom.persistence.workflow.WorkflowGraphJson;
import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

public final class JdbcJobQueue {

  public static final int MAX_OUTPUT_BYTES = 1024 * 1024;

  private static final String CLAIM_SQL =
      """
      UPDATE jobs
      SET status = 'running',
          locked_by = :workerId,
          locked_until = now() + (:leaseMillis * interval '1 millisecond'),
          attempts = attempts + 1
      WHERE id = (
        SELECT id
        FROM jobs
        WHERE (status = 'queued' AND run_after <= now())
           OR (status = 'running' AND locked_until < now() AND attempts < max_attempts)
        ORDER BY run_after, id
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      RETURNING id, run_id, node_execution_id, attempts, max_attempts, locked_by
      """;

  private static final String FIND_NODE_ID_SQL =
      "SELECT node_id FROM node_executions WHERE id = :nodeExecutionId";

  private static final String MARK_RUN_RUNNING_SQL =
      """
      UPDATE workflow_runs
      SET status = 'running', started_at = now()
      WHERE id = :runId AND status = 'queued'
      """;

  private static final String MARK_NODE_RUNNING_SQL =
      """
      UPDATE node_executions
      SET status = 'running', attempt = :attempt, started_at = COALESCE(started_at, now())
      WHERE id = :nodeExecutionId
      """;

  private static final String HEARTBEAT_SQL =
      """
      UPDATE jobs
      SET locked_until = now() + (:leaseMillis * interval '1 millisecond')
      WHERE id = :jobId AND locked_by = :workerId AND attempts = :attempt AND status = 'running'
      """;

  private static final String LOAD_CONTEXT_SQL =
      """
      SELECT r.id AS run_id,
             COALESCE(r.started_at, r.created_at) AS started_at,
             r.graph,
             r.trigger_type,
             ne.node_id,
             ne.input,
             COALESCE(
               (
                 SELECT jsonb_object_agg(prev.node_id, prev.output)
                 FROM node_executions prev
                 WHERE prev.run_id = CASE
                                       WHEN r.trigger_type = 'step_test' THEN r.source_run_id
                                       ELSE ne.run_id
                                     END
                   AND prev.status = 'succeeded'
                   AND prev.id <> ne.id
                   AND prev.output IS NOT NULL
               ),
               '{}'::jsonb
             ) AS succeeded_outputs
      FROM node_executions ne
      JOIN workflow_runs r ON r.id = ne.run_id
      WHERE ne.id = :nodeExecutionId
      """;

  private static final String LOCK_RUN_SQL =
      "SELECT status, graph, trigger_type FROM workflow_runs WHERE id = :runId FOR UPDATE";

  private static final String COMPLETE_JOB_FENCED_SQL =
      """
      UPDATE jobs
      SET status = 'done', locked_by = NULL, locked_until = NULL
      WHERE id = :jobId AND locked_by = :workerId AND attempts = :attempt AND status = 'running'
      """;

  private static final String REQUEUE_JOB_FENCED_SQL =
      """
      UPDATE jobs
      SET status = 'queued',
          locked_by = NULL,
          locked_until = NULL,
          run_after = now() + (:backoffMillis * interval '1 millisecond')
      WHERE id = :jobId AND locked_by = :workerId AND attempts = :attempt AND status = 'running'
      """;

  private static final String MARK_NODE_SUCCEEDED_SQL =
      """
      UPDATE node_executions
      SET status = 'succeeded',
          output = CAST(:output AS jsonb),
          output_port = :outputPort,
          error_code = NULL,
          error_message = NULL,
          finished_at = now()
      WHERE id = :nodeExecutionId
      """;

  private static final String MARK_NODE_QUEUED_RETRY_SQL =
      """
      UPDATE node_executions
      SET status = 'queued',
          error_code = :errorCode,
          error_message = :errorMessage
      WHERE id = :nodeExecutionId
      """;

  private static final String MARK_NODE_FAILED_SQL =
      """
      UPDATE node_executions
      SET status = 'failed',
          error_code = :errorCode,
          error_message = :errorMessage,
          finished_at = now()
      WHERE id = :nodeExecutionId
      """;

  private static final String INSERT_NODE_EXECUTION_SQL =
      """
      INSERT INTO node_executions (run_id, node_id, status, input)
      VALUES (:runId, :nodeId, 'queued', CAST(:input AS jsonb))
      RETURNING id
      """;

  private static final String INSERT_JOB_SQL =
      """
      INSERT INTO jobs (run_id, node_execution_id, status)
      VALUES (:runId, :nodeExecutionId, 'queued')
      """;

  private static final String COUNT_ACTIVE_JOBS_SQL =
      "SELECT COUNT(*) FROM jobs WHERE run_id = :runId AND status IN ('queued', 'running')";

  private static final String MARK_RUN_SUCCEEDED_SQL =
      """
      UPDATE workflow_runs
      SET status = 'succeeded', finished_at = now()
      WHERE id = :runId AND status <> 'failed'
      """;

  private static final String MARK_RUN_FAILED_SQL =
      """
      UPDATE workflow_runs
      SET status = 'failed',
          error_code = :errorCode,
          error_message = :errorMessage,
          finished_at = COALESCE(finished_at, now())
      WHERE id = :runId AND status <> 'failed'
      """;

  private static final String CANCEL_OTHER_QUEUED_JOBS_SQL =
      """
      WITH cancelled AS (
        UPDATE jobs
        SET status = 'done', locked_by = NULL, locked_until = NULL
        WHERE run_id = :runId AND status = 'queued'
        RETURNING node_execution_id
      )
      UPDATE node_executions
      SET status = 'failed',
          error_code = 'run_failed',
          error_message = 'Run failed before this node executed',
          finished_at = now()
      WHERE id IN (SELECT node_execution_id FROM cancelled)
      """;

  private static final String FIND_EXHAUSTED_RUN_IDS_SQL =
      """
      SELECT DISTINCT run_id
      FROM jobs
      WHERE status = 'running' AND locked_until < now() AND attempts >= max_attempts
      """;

  private static final String LOCK_EXHAUSTED_JOBS_FOR_RUN_SQL =
      """
      SELECT id, node_execution_id, attempts
      FROM jobs
      WHERE run_id = :runId
        AND status = 'running'
        AND locked_until < now()
        AND attempts >= max_attempts
      FOR UPDATE SKIP LOCKED
      """;

  private static final String COMPLETE_JOB_BY_ID_SQL =
      "UPDATE jobs SET status = 'done', locked_by = NULL, locked_until = NULL WHERE id = :jobId";

  private final JdbcClient jdbcClient;
  private final TransactionTemplate transactionTemplate;
  private final WorkflowGraphJson graphJson;
  private final JsonMapCodec mapCodec;
  private final OutboxWriter outboxWriter;

  public JdbcJobQueue(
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

  public Optional<ClaimedJob> claim(String workerId, Duration lease) {
    Objects.requireNonNull(workerId, "workerId must not be null");
    Objects.requireNonNull(lease, "lease must not be null");

    return transactionTemplate.execute(status -> {
      Optional<ClaimRow> maybeClaimed =
          jdbcClient
              .sql(CLAIM_SQL)
              .param("workerId", workerId)
              .param("leaseMillis", lease.toMillis())
              .query(JdbcJobQueue::mapClaimRow)
              .optional();

      if (maybeClaimed.isEmpty()) {
        return Optional.empty();
      }

      ClaimRow row = maybeClaimed.get();
      String nodeIdRaw =
          jdbcClient
              .sql(FIND_NODE_ID_SQL)
              .param("nodeExecutionId", row.nodeExecutionId())
              .query(String.class)
              .single();

      int runStarted = jdbcClient.sql(MARK_RUN_RUNNING_SQL).param("runId", row.runId()).update();
      if (runStarted == 1) {
        outboxWriter.writeRunEvent(row.runId(), "run.started", "running", null);
      }
      jdbcClient
          .sql(MARK_NODE_RUNNING_SQL)
          .param("attempt", row.attempts())
          .param("nodeExecutionId", row.nodeExecutionId())
          .update();
      outboxWriter.writeNodeEvent(
          row.runId(),
          row.nodeExecutionId(),
          nodeIdRaw,
          "node.started",
          "running",
          row.attempts(),
          null);

      return Optional.of(
          new ClaimedJob(
              row.jobId(),
              row.runId(),
              row.nodeExecutionId(),
              new NodeId(nodeIdRaw),
              row.attempts(),
              row.maxAttempts(),
              row.workerId()));
    });
  }

  public boolean heartbeat(UUID jobId, String workerId, int attempt, Duration lease) {
    Objects.requireNonNull(jobId, "jobId must not be null");
    Objects.requireNonNull(workerId, "workerId must not be null");
    Objects.requireNonNull(lease, "lease must not be null");

    int updated =
        jdbcClient
            .sql(HEARTBEAT_SQL)
            .param("leaseMillis", lease.toMillis())
            .param("jobId", jobId)
            .param("workerId", workerId)
            .param("attempt", attempt)
            .update();
    return updated == 1;
  }

  public LoadedJobContext loadContext(ClaimedJob job) {
    Objects.requireNonNull(job, "job must not be null");
    return jdbcClient
        .sql(LOAD_CONTEXT_SQL)
        .param("nodeExecutionId", job.nodeExecutionId())
        .query((rs, rowNum) -> {
          UUID runId = rs.getObject("run_id", UUID.class);
          Instant startedAt = rs.getObject("started_at", OffsetDateTime.class).toInstant();
          WorkflowGraph graph = graphJson.fromJson(rs.getString("graph"));
          RunTriggerType triggerType =
              RunTriggerType.fromDatabaseValue(rs.getString("trigger_type"));
          NodeId nodeId = new NodeId(rs.getString("node_id"));
          Node node =
              graph
                  .node(nodeId)
                  .orElseThrow(
                      () -> new IllegalStateException("Node missing in snapshot: " + nodeId));
          Map<String, Object> input = mapCodec.fromJson(rs.getString("input"));
          Map<String, Object> succeededByNodeId =
              mapCodec.fromJson(rs.getString("succeeded_outputs"));

          Set<NodeId> allowedUpstream =
              triggerType == RunTriggerType.STEP_TEST
                  ? RunPlanner.upstreamNodeIds(graph, nodeId)
                  : null;

          Map<String, Map<String, Object>> nodeOutputs = new LinkedHashMap<>();
          Map<String, Object> triggerOutput = Map.of();
          if (succeededByNodeId != null) {
            for (Node graphNode : graph.nodes()) {
              if (allowedUpstream != null && !allowedUpstream.contains(graphNode.id())) {
                continue;
              }
              Object rawOut = succeededByNodeId.get(graphNode.id().value());
              if (rawOut instanceof Map<?, ?> rawMap) {
                Map<String, Object> typedOut = new LinkedHashMap<>();
                for (Map.Entry<?, ?> entry : rawMap.entrySet()) {
                  typedOut.put(String.valueOf(entry.getKey()), entry.getValue());
                }
                nodeOutputs.put(graphNode.name(), typedOut);
                if (graphNode.type().isTrigger() && triggerOutput.isEmpty()) {
                  triggerOutput = typedOut;
                }
              }
            }
          }

          return new LoadedJobContext(
              node, input == null ? Map.of() : input, nodeOutputs, triggerOutput, runId, startedAt);
        })
        .single();
  }

  public CompletionOutcome completeSuccess(
      ClaimedJob job, String outputPort, Map<String, Object> output) {
    Objects.requireNonNull(job, "job must not be null");
    Objects.requireNonNull(outputPort, "outputPort must not be null");
    Objects.requireNonNull(output, "output must not be null");

    String outputJson = mapCodec.toJson(output);
    if (outputJson.getBytes(StandardCharsets.UTF_8).length > MAX_OUTPUT_BYTES) {
      return completeFailure(
          job, "output_too_large", "Node output exceeds maximum size of 1 MiB", false);
    }

    return transactionTemplate.execute(status -> {
      LockedRun run =
          jdbcClient
              .sql(LOCK_RUN_SQL)
              .param("runId", job.runId())
              .query(this::mapLockedRun)
              .single();

      int fenced =
          jdbcClient
              .sql(COMPLETE_JOB_FENCED_SQL)
              .param("jobId", job.jobId())
              .param("workerId", job.workerId())
              .param("attempt", job.attempt())
              .update();
      if (fenced == 0) {
        return CompletionOutcome.LOST_LEASE;
      }

      jdbcClient
          .sql(MARK_NODE_SUCCEEDED_SQL)
          .param("output", outputJson)
          .param("outputPort", outputPort)
          .param("nodeExecutionId", job.nodeExecutionId())
          .update();
      outboxWriter.writeNodeEvent(
          job.runId(),
          job.nodeExecutionId(),
          job.nodeId().value(),
          "node.succeeded",
          "succeeded",
          job.attempt(),
          null);

      if (!"failed".equals(run.status())) {
        List<NodeId> nextNodes =
            RunPlanner.nextNodes(run.graph(), job.nodeId(), outputPort, run.triggerType());
        for (NodeId nextNodeId : nextNodes) {
          UUID nextNodeExecId =
              jdbcClient
                  .sql(INSERT_NODE_EXECUTION_SQL)
                  .param("runId", job.runId())
                  .param("nodeId", nextNodeId.value())
                  .param("input", outputJson)
                  .query(UUID.class)
                  .single();

          jdbcClient
              .sql(INSERT_JOB_SQL)
              .param("runId", job.runId())
              .param("nodeExecutionId", nextNodeExecId)
              .update();
        }

        long remaining =
            jdbcClient
                .sql(COUNT_ACTIVE_JOBS_SQL)
                .param("runId", job.runId())
                .query(Long.class)
                .single();
        if (remaining == 0L) {
          int marked = jdbcClient.sql(MARK_RUN_SUCCEEDED_SQL).param("runId", job.runId()).update();
          if (marked == 1) {
            outboxWriter.writeRunEvent(job.runId(), "run.succeeded", "succeeded", null);
          }
        }
      }

      return CompletionOutcome.COMPLETED;
    });
  }

  public CompletionOutcome completeFailure(
      ClaimedJob job, String errorCode, String errorMessage, boolean retryable) {
    return completeFailure(
        job, errorCode, errorMessage, retryable, Duration.ofSeconds(job.attempt() * 2L));
  }

  public CompletionOutcome completeFailure(
      ClaimedJob job,
      String errorCode,
      String errorMessage,
      boolean retryable,
      Duration retryBackoff) {
    Objects.requireNonNull(job, "job must not be null");
    Objects.requireNonNull(errorCode, "errorCode must not be null");
    Objects.requireNonNull(errorMessage, "errorMessage must not be null");
    Objects.requireNonNull(retryBackoff, "retryBackoff must not be null");

    return transactionTemplate.execute(status -> {
      LockedRun run =
          jdbcClient
              .sql(LOCK_RUN_SQL)
              .param("runId", job.runId())
              .query(this::mapLockedRun)
              .single();

      if (retryable && job.attempt() < job.maxAttempts() && !"failed".equals(run.status())) {
        int fenced =
            jdbcClient
                .sql(REQUEUE_JOB_FENCED_SQL)
                .param("backoffMillis", retryBackoff.toMillis())
                .param("jobId", job.jobId())
                .param("workerId", job.workerId())
                .param("attempt", job.attempt())
                .update();
        if (fenced == 0) {
          return CompletionOutcome.LOST_LEASE;
        }

        jdbcClient
            .sql(MARK_NODE_QUEUED_RETRY_SQL)
            .param("errorCode", errorCode)
            .param("errorMessage", errorMessage)
            .param("nodeExecutionId", job.nodeExecutionId())
            .update();
        return CompletionOutcome.RETRIED;
      }

      int fenced =
          jdbcClient
              .sql(COMPLETE_JOB_FENCED_SQL)
              .param("jobId", job.jobId())
              .param("workerId", job.workerId())
              .param("attempt", job.attempt())
              .update();
      if (fenced == 0) {
        return CompletionOutcome.LOST_LEASE;
      }

      failRunAndCancelRemaining(
          job.nodeExecutionId(),
          job.nodeId().value(),
          job.attempt(),
          job.runId(),
          errorCode,
          errorMessage);
      return CompletionOutcome.FAILED;
    });
  }

  public int failExhaustedJobs() {
    List<UUID> runIds = jdbcClient.sql(FIND_EXHAUSTED_RUN_IDS_SQL).query(UUID.class).list();
    int failedCount = 0;

    for (UUID runId : runIds) {
      Integer reapedForRun =
          transactionTemplate.execute(status -> {
            Optional<LockedRun> lockedRun =
                jdbcClient
                    .sql(LOCK_RUN_SQL)
                    .param("runId", runId)
                    .query(this::mapLockedRun)
                    .optional();
            if (lockedRun.isEmpty()) {
              return 0;
            }

            List<ExhaustedJobRow> exhaustedJobs =
                jdbcClient
                    .sql(LOCK_EXHAUSTED_JOBS_FOR_RUN_SQL)
                    .param("runId", runId)
                    .query((rs, rowNum) ->
                        new ExhaustedJobRow(
                            rs.getObject("id", UUID.class),
                            rs.getObject("node_execution_id", UUID.class),
                            rs.getInt("attempts")))
                    .list();

            for (ExhaustedJobRow job : exhaustedJobs) {
              jdbcClient.sql(COMPLETE_JOB_BY_ID_SQL).param("jobId", job.jobId()).update();
              String nodeIdRaw =
                  jdbcClient
                      .sql(FIND_NODE_ID_SQL)
                      .param("nodeExecutionId", job.nodeExecutionId())
                      .query(String.class)
                      .single();
              String message =
                  "Worker stopped responding " + job.attempts() + " times while running this node";
              failRunAndCancelRemaining(
                  job.nodeExecutionId(), nodeIdRaw, job.attempts(), runId, "worker_lost", message);
            }
            return exhaustedJobs.size();
          });
      if (reapedForRun != null) {
        failedCount += reapedForRun;
      }
    }

    return failedCount;
  }

  private void failRunAndCancelRemaining(
      UUID nodeExecutionId,
      String nodeId,
      int attempt,
      UUID runId,
      String errorCode,
      String errorMessage) {
    jdbcClient
        .sql(MARK_NODE_FAILED_SQL)
        .param("errorCode", errorCode)
        .param("errorMessage", errorMessage)
        .param("nodeExecutionId", nodeExecutionId)
        .update();
    outboxWriter.writeNodeEvent(
        runId, nodeExecutionId, nodeId, "node.failed", "failed", attempt, errorCode);

    int runMarkedFailed =
        jdbcClient
            .sql(MARK_RUN_FAILED_SQL)
            .param("errorCode", errorCode)
            .param("errorMessage", errorMessage)
            .param("runId", runId)
            .update();
    if (runMarkedFailed == 1) {
      outboxWriter.writeRunEvent(runId, "run.failed", "failed", errorCode);
    }

    jdbcClient.sql(CANCEL_OTHER_QUEUED_JOBS_SQL).param("runId", runId).update();
  }

  private static ClaimRow mapClaimRow(ResultSet rs, int rowNum) throws SQLException {
    return new ClaimRow(
        rs.getObject("id", UUID.class),
        rs.getObject("run_id", UUID.class),
        rs.getObject("node_execution_id", UUID.class),
        rs.getInt("attempts"),
        rs.getInt("max_attempts"),
        rs.getString("locked_by"));
  }

  private LockedRun mapLockedRun(ResultSet rs, int rowNum) throws SQLException {
    return new LockedRun(
        rs.getString("status"),
        graphJson.fromJson(rs.getString("graph")),
        RunTriggerType.fromDatabaseValue(rs.getString("trigger_type")));
  }

  private record ClaimRow(
      UUID jobId,
      UUID runId,
      UUID nodeExecutionId,
      int attempts,
      int maxAttempts,
      String workerId) {}

  private record LockedRun(String status, WorkflowGraph graph, RunTriggerType triggerType) {}

  private record ExhaustedJobRow(UUID jobId, UUID nodeExecutionId, int attempts) {}
}
