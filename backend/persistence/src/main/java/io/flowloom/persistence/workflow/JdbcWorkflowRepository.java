package io.flowloom.persistence.workflow;

import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workflow.NewWorkflow;
import io.flowloom.security.workflow.SaveWorkflowResult;
import io.flowloom.security.workflow.Workflow;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workflow.WorkflowRepository;
import io.flowloom.security.workflow.WorkflowSummary;
import io.flowloom.security.workspace.WorkspaceId;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;

public final class JdbcWorkflowRepository implements WorkflowRepository {

  private static final String CREATE_SQL =
      """
      INSERT INTO workflows (workspace_id, name, draft_graph, created_by)
      VALUES (:workspaceId, :name, CAST(:draftGraph AS jsonb), :createdBy)
      RETURNING id, workspace_id, name, draft_graph, draft_revision, created_by, created_at, updated_at
      """;

  private static final String LIST_BY_WORKSPACE_SQL =
      """
      SELECT id, name, updated_at
      FROM workflows
      WHERE workspace_id = :workspaceId
      ORDER BY updated_at DESC, id
      """;

  private static final String FIND_SQL =
      """
      SELECT id, workspace_id, name, draft_graph, draft_revision, created_by, created_at, updated_at
      FROM workflows
      WHERE workspace_id = :workspaceId AND id = :id
      """;

  private static final String SAVE_DRAFT_SQL =
      """
      UPDATE workflows
      SET name = :name,
          draft_graph = CAST(:draftGraph AS jsonb),
          draft_revision = draft_revision + 1,
          updated_at = now()
      WHERE id = :id AND workspace_id = :workspaceId AND draft_revision = :expectedRevision
      RETURNING id, workspace_id, name, draft_graph, draft_revision, created_by, created_at, updated_at
      """;

  private static final String FIND_REVISION_SQL =
      """
      SELECT draft_revision
      FROM workflows
      WHERE id = :id AND workspace_id = :workspaceId
      """;

  private final JdbcClient jdbcClient;
  private final WorkflowGraphJson graphJson;

  public JdbcWorkflowRepository(JdbcClient jdbcClient, WorkflowGraphJson graphJson) {
    this.jdbcClient = Objects.requireNonNull(jdbcClient, "jdbcClient must not be null");
    this.graphJson = Objects.requireNonNull(graphJson, "graphJson must not be null");
  }

  @Override
  public Workflow create(NewWorkflow newWorkflow) {
    Objects.requireNonNull(newWorkflow, "newWorkflow must not be null");
    return jdbcClient
        .sql(CREATE_SQL)
        .param("workspaceId", newWorkflow.workspaceId().value())
        .param("name", newWorkflow.name())
        .param("draftGraph", graphJson.toJson(newWorkflow.graph()))
        .param("createdBy", newWorkflow.createdBy().value())
        .query(this::mapWorkflow)
        .single();
  }

  @Override
  public List<WorkflowSummary> listByWorkspace(WorkspaceId workspaceId) {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    return jdbcClient
        .sql(LIST_BY_WORKSPACE_SQL)
        .param("workspaceId", workspaceId.value())
        .query(JdbcWorkflowRepository::mapSummary)
        .list();
  }

  @Override
  public Optional<Workflow> find(WorkspaceId workspaceId, WorkflowId workflowId) {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    return jdbcClient
        .sql(FIND_SQL)
        .param("workspaceId", workspaceId.value())
        .param("id", workflowId.value())
        .query(this::mapWorkflow)
        .optional();
  }

  @Override
  public SaveWorkflowResult saveDraft(
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      String name,
      WorkflowGraph graph,
      long expectedRevision) {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(name, "name must not be null");
    Objects.requireNonNull(graph, "graph must not be null");

    Optional<Workflow> updated =
        jdbcClient
            .sql(SAVE_DRAFT_SQL)
            .param("id", workflowId.value())
            .param("workspaceId", workspaceId.value())
            .param("name", name)
            .param("draftGraph", graphJson.toJson(graph))
            .param("expectedRevision", expectedRevision)
            .query(this::mapWorkflow)
            .optional();

    if (updated.isPresent()) {
      return new SaveWorkflowResult.Saved(updated.get());
    }

    Optional<Long> currentRevision =
        jdbcClient
            .sql(FIND_REVISION_SQL)
            .param("id", workflowId.value())
            .param("workspaceId", workspaceId.value())
            .query(Long.class)
            .optional();

    return currentRevision
        .<SaveWorkflowResult>map(SaveWorkflowResult.StaleRevision::new)
        .orElseGet(SaveWorkflowResult.NotFound::new);
  }

  private Workflow mapWorkflow(ResultSet rs, int rowNum) throws SQLException {
    UUID id = rs.getObject("id", UUID.class);
    UUID workspaceId = rs.getObject("workspace_id", UUID.class);
    String name = rs.getString("name");
    String draftGraphJson = rs.getString("draft_graph");
    long revision = rs.getLong("draft_revision");
    UUID createdBy = rs.getObject("created_by", UUID.class);
    OffsetDateTime createdAt = rs.getObject("created_at", OffsetDateTime.class);
    OffsetDateTime updatedAt = rs.getObject("updated_at", OffsetDateTime.class);
    return new Workflow(
        new WorkflowId(id),
        new WorkspaceId(workspaceId),
        name,
        graphJson.fromJson(draftGraphJson),
        revision,
        new UserId(createdBy),
        createdAt.toInstant(),
        updatedAt.toInstant());
  }

  private static WorkflowSummary mapSummary(ResultSet rs, int rowNum) throws SQLException {
    UUID id = rs.getObject("id", UUID.class);
    String name = rs.getString("name");
    OffsetDateTime updatedAt = rs.getObject("updated_at", OffsetDateTime.class);
    return new WorkflowSummary(new WorkflowId(id), name, updatedAt.toInstant());
  }
}
