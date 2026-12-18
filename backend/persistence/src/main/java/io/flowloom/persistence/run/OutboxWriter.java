package io.flowloom.persistence.run;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;

public final class OutboxWriter {

  private static final String INSERT_SQL =
      """
      INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload)
      VALUES (:aggregateType, :aggregateId, :eventType, CAST(:payload AS jsonb))
      """;

  private final JdbcClient jdbcClient;
  private final JsonMapCodec mapCodec;

  public OutboxWriter(JdbcClient jdbcClient, JsonMapCodec mapCodec) {
    this.jdbcClient = Objects.requireNonNull(jdbcClient, "jdbcClient must not be null");
    this.mapCodec = Objects.requireNonNull(mapCodec, "mapCodec must not be null");
  }

  public void writeRunEvent(UUID runId, String eventType, String status, String errorCode) {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("runId", runId.toString());
    payload.put("status", status);
    payload.put("at", Instant.now().toString());
    if (errorCode != null) {
      payload.put("errorCode", errorCode);
    }
    insert("workflow_run", runId, eventType, payload);
  }

  public void writeNodeEvent(
      UUID runId,
      UUID nodeExecutionId,
      String nodeId,
      String eventType,
      String status,
      int attempt,
      String errorCode) {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("runId", runId.toString());
    payload.put("nodeExecutionId", nodeExecutionId.toString());
    payload.put("nodeId", nodeId);
    payload.put("status", status);
    payload.put("attempt", attempt);
    payload.put("at", Instant.now().toString());
    if (errorCode != null) {
      payload.put("errorCode", errorCode);
    }
    insert("workflow_run", runId, eventType, payload);
  }

  private void insert(
      String aggregateType, UUID aggregateId, String eventType, Map<String, Object> payload) {
    jdbcClient
        .sql(INSERT_SQL)
        .param("aggregateType", aggregateType)
        .param("aggregateId", aggregateId)
        .param("eventType", eventType)
        .param("payload", mapCodec.toJson(payload))
        .update();
  }
}
