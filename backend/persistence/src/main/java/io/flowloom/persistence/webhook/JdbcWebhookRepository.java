package io.flowloom.persistence.webhook;

import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.persistence.workflow.WorkflowGraphJson;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.token.TokenHash;
import io.flowloom.security.webhook.WebhookEndpointSummary;
import io.flowloom.security.webhook.WebhookRepository;
import io.flowloom.security.webhook.WebhookTarget;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workspace.WorkspaceId;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;

public final class JdbcWebhookRepository implements WebhookRepository {

  private static final String UPSERT_SQL =
      """
      INSERT INTO webhook_endpoints (workflow_id, node_id, token_hash, created_by)
      VALUES (:workflowId, :nodeId, :tokenHash, :createdBy)
      ON CONFLICT (workflow_id, node_id)
      DO UPDATE SET token_hash = EXCLUDED.token_hash,
                    created_by = EXCLUDED.created_by,
                    created_at = now()
      """;

  private static final String DELETE_SQL =
      "DELETE FROM webhook_endpoints WHERE workflow_id = :workflowId AND node_id = :nodeId";

  private static final String LIST_SQL =
      """
      SELECT node_id, created_at
      FROM webhook_endpoints
      WHERE workflow_id = :workflowId
      ORDER BY created_at, node_id
      """;

  private static final String FIND_BY_TOKEN_HASH_SQL =
      """
      SELECT w.workspace_id, e.workflow_id, e.node_id, e.created_by,
             v.id AS published_version_id,
             v.graph AS published_graph
      FROM webhook_endpoints e
      JOIN workflows w ON w.id = e.workflow_id
      LEFT JOIN workflow_versions v ON v.id = w.published_version_id
      WHERE e.token_hash = :tokenHash
      """;

  private final JdbcClient jdbcClient;
  private final WorkflowGraphJson graphJson;

  public JdbcWebhookRepository(JdbcClient jdbcClient) {
    this(jdbcClient, new WorkflowGraphJson());
  }

  public JdbcWebhookRepository(JdbcClient jdbcClient, WorkflowGraphJson graphJson) {
    this.jdbcClient = Objects.requireNonNull(jdbcClient, "jdbcClient must not be null");
    this.graphJson = Objects.requireNonNull(graphJson, "graphJson must not be null");
  }

  @Override
  public void upsert(WorkflowId workflowId, NodeId nodeId, TokenHash tokenHash, UserId createdBy) {
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(nodeId, "nodeId must not be null");
    Objects.requireNonNull(tokenHash, "tokenHash must not be null");
    Objects.requireNonNull(createdBy, "createdBy must not be null");

    jdbcClient
        .sql(UPSERT_SQL)
        .param("workflowId", workflowId.value())
        .param("nodeId", nodeId.value())
        .param("tokenHash", tokenHash.bytes())
        .param("createdBy", createdBy.value())
        .update();
  }

  @Override
  public void delete(WorkflowId workflowId, NodeId nodeId) {
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(nodeId, "nodeId must not be null");

    jdbcClient
        .sql(DELETE_SQL)
        .param("workflowId", workflowId.value())
        .param("nodeId", nodeId.value())
        .update();
  }

  @Override
  public List<WebhookEndpointSummary> listByWorkflow(WorkflowId workflowId) {
    Objects.requireNonNull(workflowId, "workflowId must not be null");

    return jdbcClient
        .sql(LIST_SQL)
        .param("workflowId", workflowId.value())
        .query((rs, rowNum) ->
            new WebhookEndpointSummary(
                new NodeId(rs.getString("node_id")),
                rs.getObject("created_at", OffsetDateTime.class).toInstant()))
        .list();
  }

  @Override
  public Optional<WebhookTarget> findByTokenHash(TokenHash tokenHash) {
    Objects.requireNonNull(tokenHash, "tokenHash must not be null");

    return jdbcClient
        .sql(FIND_BY_TOKEN_HASH_SQL)
        .param("tokenHash", tokenHash.bytes())
        .query((rs, rowNum) -> {
          UUID publishedVersionId = rs.getObject("published_version_id", UUID.class);
          String publishedGraphJson = rs.getString("published_graph");
          WorkflowGraph publishedGraph =
              publishedGraphJson == null ? null : graphJson.fromJson(publishedGraphJson);
          return new WebhookTarget(
              new WorkspaceId(rs.getObject("workspace_id", UUID.class)),
              new WorkflowId(rs.getObject("workflow_id", UUID.class)),
              new NodeId(rs.getString("node_id")),
              new UserId(rs.getObject("created_by", UUID.class)),
              publishedVersionId,
              publishedGraph);
        })
        .optional();
  }
}
