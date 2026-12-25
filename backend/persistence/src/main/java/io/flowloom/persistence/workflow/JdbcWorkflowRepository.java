package io.flowloom.persistence.workflow;

import io.flowloom.engine.graph.GraphError;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workflow.NewWorkflow;
import io.flowloom.security.workflow.PublishWorkflowResult;
import io.flowloom.security.workflow.PublishedBy;
import io.flowloom.security.workflow.PublishedInfo;
import io.flowloom.security.workflow.PublishedWorkflowVersion;
import io.flowloom.security.workflow.SaveWorkflowResult;
import io.flowloom.security.workflow.Workflow;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workflow.WorkflowRepository;
import io.flowloom.security.workflow.WorkflowSummary;
import io.flowloom.security.workflow.WorkflowVersionDetail;
import io.flowloom.security.workflow.WorkflowVersionList;
import io.flowloom.security.workflow.WorkflowVersionSummary;
import io.flowloom.security.workspace.WorkspaceId;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

public final class JdbcWorkflowRepository implements WorkflowRepository {

  private static final String CREATE_SQL =
      """
      INSERT INTO workflows (workspace_id, name, draft_graph, created_by)
      VALUES (:workspaceId, :name, CAST(:draftGraph AS jsonb), :createdBy)
      RETURNING id, workspace_id, name, draft_graph, draft_revision, created_by, created_at, updated_at,
                NULL::int AS published_version_number,
                NULL::timestamptz AS published_at,
                NULL::uuid AS published_by,
                NULL::text AS published_by_name,
                TRUE AS has_unpublished_changes,
                NULL::jsonb AS published_graph
      """;

  private static final String LIST_BY_WORKSPACE_SQL =
      """
      SELECT w.id, w.name, w.updated_at, v.version_number AS published_version_number
      FROM workflows w
      LEFT JOIN workflow_versions v ON v.id = w.published_version_id
      WHERE w.workspace_id = :workspaceId
      ORDER BY w.updated_at DESC, w.id
      """;

  private static final String FIND_SQL =
      """
      SELECT w.id, w.workspace_id, w.name, w.draft_graph, w.draft_revision,
             w.created_by, w.created_at, w.updated_at,
             v.version_number AS published_version_number,
             v.published_at,
             v.published_by,
             u.display_name AS published_by_name,
             (v.id IS NULL OR w.draft_graph <> v.graph) AS has_unpublished_changes,
             v.graph AS published_graph
      FROM workflows w
      LEFT JOIN workflow_versions v ON v.id = w.published_version_id
      LEFT JOIN users u ON u.id = v.published_by
      WHERE w.workspace_id = :workspaceId AND w.id = :id
      """;

  private static final String SAVE_DRAFT_SQL =
      """
      WITH updated AS (
        UPDATE workflows
        SET name = :name,
            draft_graph = CAST(:draftGraph AS jsonb),
            draft_revision = draft_revision + 1,
            updated_at = now()
        WHERE id = :id AND workspace_id = :workspaceId AND draft_revision = :expectedRevision
        RETURNING id, workspace_id, name, draft_graph, draft_revision,
                  created_by, created_at, updated_at, published_version_id
      )
      SELECT w.id, w.workspace_id, w.name, w.draft_graph, w.draft_revision,
             w.created_by, w.created_at, w.updated_at,
             v.version_number AS published_version_number,
             v.published_at,
             v.published_by,
             u.display_name AS published_by_name,
             (v.id IS NULL OR w.draft_graph <> v.graph) AS has_unpublished_changes,
             v.graph AS published_graph
      FROM updated w
      LEFT JOIN workflow_versions v ON v.id = w.published_version_id
      LEFT JOIN users u ON u.id = v.published_by
      """;

  private static final String FIND_REVISION_SQL =
      """
      SELECT draft_revision
      FROM workflows
      WHERE id = :id AND workspace_id = :workspaceId
      """;

  private static final String LOCK_FOR_PUBLISH_SQL =
      """
      SELECT draft_graph, draft_revision, published_version_id
      FROM workflows
      WHERE workspace_id = :workspaceId AND id = :id
      FOR UPDATE
      """;

  private static final String CHECK_GRAPH_DIFFERS_SQL =
      """
      SELECT (graph <> CAST(:draftGraph AS jsonb))
      FROM workflow_versions
      WHERE id = :publishedVersionId
      """;

  private static final String NEXT_VERSION_NUMBER_SQL =
      """
      SELECT COALESCE(MAX(version_number), 0) + 1
      FROM workflow_versions
      WHERE workflow_id = :workflowId
      """;

  private static final String INSERT_VERSION_SQL =
      """
      INSERT INTO workflow_versions (
        workflow_id, version_number, graph, message, source_revision, published_by
      )
      VALUES (
        :workflowId, :versionNumber, CAST(:graph AS jsonb), :message, :sourceRevision, :publishedBy
      )
      RETURNING id, version_number, message, published_at
      """;

  private static final String SET_PUBLISHED_VERSION_SQL =
      """
      UPDATE workflows
      SET published_version_id = :versionId
      WHERE id = :workflowId
      """;

  private static final String FIND_USER_DISPLAY_NAME_SQL =
      "SELECT display_name FROM users WHERE id = :userId";

  private static final String LIST_VERSIONS_SQL =
      """
      SELECT v.version_number,
             v.message,
             v.published_at,
             v.published_by,
             u.display_name AS published_by_name,
             (w.published_version_id = v.id) AS is_live
      FROM workflows w
      LEFT JOIN workflow_versions v ON v.workflow_id = w.id
      LEFT JOIN users u ON u.id = v.published_by
      WHERE w.workspace_id = :workspaceId AND w.id = :workflowId
      ORDER BY v.version_number DESC NULLS LAST
      LIMIT :limitPlusOne
      """;

  private static final String LIST_VERSIONS_BEFORE_SQL =
      """
      SELECT v.version_number,
             v.message,
             v.published_at,
             v.published_by,
             u.display_name AS published_by_name,
             (w.published_version_id = v.id) AS is_live
      FROM workflows w
      LEFT JOIN workflow_versions v
        ON v.workflow_id = w.id AND v.version_number < :before
      LEFT JOIN users u ON u.id = v.published_by
      WHERE w.workspace_id = :workspaceId AND w.id = :workflowId
      ORDER BY v.version_number DESC NULLS LAST
      LIMIT :limitPlusOne
      """;

  private static final String FIND_VERSION_SQL =
      """
      SELECT v.version_number,
             v.message,
             v.published_at,
             v.published_by,
             u.display_name AS published_by_name,
             (w.published_version_id = v.id) AS is_live,
             v.graph
      FROM workflows w
      JOIN workflow_versions v ON v.workflow_id = w.id
      JOIN users u ON u.id = v.published_by
      WHERE w.workspace_id = :workspaceId
        AND w.id = :workflowId
        AND v.version_number = :versionNumber
      """;

  private final JdbcClient jdbcClient;
  private final TransactionTemplate transactionTemplate;
  private final WorkflowGraphJson graphJson;

  public JdbcWorkflowRepository(
      JdbcClient jdbcClient,
      PlatformTransactionManager transactionManager,
      WorkflowGraphJson graphJson) {
    this.jdbcClient = Objects.requireNonNull(jdbcClient, "jdbcClient must not be null");
    this.transactionTemplate =
        new TransactionTemplate(
            Objects.requireNonNull(transactionManager, "transactionManager must not be null"));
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

  @Override
  public PublishWorkflowResult publish(
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      long expectedRevision,
      String message,
      UserId publishedBy,
      Function<WorkflowGraph, List<GraphError>> validator) {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(publishedBy, "publishedBy must not be null");
    Objects.requireNonNull(validator, "validator must not be null");

    return transactionTemplate.execute(status -> {
      Optional<LockedDraftRow> maybeRow =
          jdbcClient
              .sql(LOCK_FOR_PUBLISH_SQL)
              .param("workspaceId", workspaceId.value())
              .param("id", workflowId.value())
              .query((rs, rowNum) ->
                  new LockedDraftRow(
                      rs.getString("draft_graph"),
                      rs.getLong("draft_revision"),
                      rs.getObject("published_version_id", UUID.class)))
              .optional();

      if (maybeRow.isEmpty()) {
        return new PublishWorkflowResult.NotFound();
      }

      LockedDraftRow row = maybeRow.get();
      if (row.draftRevision() != expectedRevision) {
        return new PublishWorkflowResult.StaleRevision(row.draftRevision());
      }

      WorkflowGraph graph = graphJson.fromJson(row.draftGraphJson());
      List<GraphError> errors = validator.apply(graph);
      if (!errors.isEmpty()) {
        return new PublishWorkflowResult.InvalidWorkflow(errors);
      }

      boolean hasUnpublishedChanges =
          row.publishedVersionId() == null
              || jdbcClient
                  .sql(CHECK_GRAPH_DIFFERS_SQL)
                  .param("publishedVersionId", row.publishedVersionId())
                  .param("draftGraph", row.draftGraphJson())
                  .query(Boolean.class)
                  .optional()
                  .orElse(true);

      if (!hasUnpublishedChanges) {
        return new PublishWorkflowResult.NothingToPublish();
      }

      int nextNumber =
          jdbcClient
              .sql(NEXT_VERSION_NUMBER_SQL)
              .param("workflowId", workflowId.value())
              .query(Integer.class)
              .single();

      InsertedVersionRow inserted =
          jdbcClient
              .sql(INSERT_VERSION_SQL)
              .param("workflowId", workflowId.value())
              .param("versionNumber", nextNumber)
              .param("graph", row.draftGraphJson())
              .param("message", message)
              .param("sourceRevision", row.draftRevision())
              .param("publishedBy", publishedBy.value())
              .query((rs, rowNum) ->
                  new InsertedVersionRow(
                      rs.getObject("id", UUID.class),
                      rs.getInt("version_number"),
                      rs.getString("message"),
                      rs.getObject("published_at", OffsetDateTime.class).toInstant()))
              .single();

      jdbcClient
          .sql(SET_PUBLISHED_VERSION_SQL)
          .param("versionId", inserted.id())
          .param("workflowId", workflowId.value())
          .update();

      String displayName =
          jdbcClient
              .sql(FIND_USER_DISPLAY_NAME_SQL)
              .param("userId", publishedBy.value())
              .query(String.class)
              .single();

      return new PublishWorkflowResult.Published(
          new PublishedWorkflowVersion(
              inserted.id(),
              inserted.versionNumber(),
              inserted.message(),
              inserted.publishedAt(),
              new PublishedBy(publishedBy, displayName)));
    });
  }

  @Override
  public Optional<WorkflowVersionList> listVersions(
      WorkspaceId workspaceId, WorkflowId workflowId, int limit, Integer before) {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");

    List<Optional<WorkflowVersionSummary>> rows;
    if (before == null) {
      rows =
          jdbcClient
              .sql(LIST_VERSIONS_SQL)
              .param("workspaceId", workspaceId.value())
              .param("workflowId", workflowId.value())
              .param("limitPlusOne", limit + 1)
              .query(JdbcWorkflowRepository::mapOptionalVersionSummary)
              .list();
    } else {
      rows =
          jdbcClient
              .sql(LIST_VERSIONS_BEFORE_SQL)
              .param("workspaceId", workspaceId.value())
              .param("workflowId", workflowId.value())
              .param("before", before)
              .param("limitPlusOne", limit + 1)
              .query(JdbcWorkflowRepository::mapOptionalVersionSummary)
              .list();
    }

    if (rows.isEmpty()) {
      return Optional.empty();
    }
    if (rows.size() == 1 && rows.getFirst().isEmpty()) {
      return Optional.of(new WorkflowVersionList(List.of(), null));
    }

    List<WorkflowVersionSummary> items = rows.stream().flatMap(Optional::stream).toList();
    boolean hasMore = items.size() > limit;
    List<WorkflowVersionSummary> page = hasMore ? items.subList(0, limit) : items;
    Integer nextBefore = hasMore ? page.getLast().versionNumber() : null;
    return Optional.of(new WorkflowVersionList(List.copyOf(page), nextBefore));
  }

  @Override
  public Optional<WorkflowVersionDetail> findVersion(
      WorkspaceId workspaceId, WorkflowId workflowId, int versionNumber) {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");

    return jdbcClient
        .sql(FIND_VERSION_SQL)
        .param("workspaceId", workspaceId.value())
        .param("workflowId", workflowId.value())
        .param("versionNumber", versionNumber)
        .query(this::mapVersionDetail)
        .optional();
  }

  private static Optional<WorkflowVersionSummary> mapOptionalVersionSummary(
      ResultSet rs, int rowNum) throws SQLException {
    Integer versionNumber = rs.getObject("version_number", Integer.class);
    if (versionNumber == null) {
      return Optional.empty();
    }
    String message = rs.getString("message");
    Instant publishedAt = rs.getObject("published_at", OffsetDateTime.class).toInstant();
    UUID publishedById = rs.getObject("published_by", UUID.class);
    String publishedByName = rs.getString("published_by_name");
    boolean isLive = rs.getBoolean("is_live");
    return Optional.of(
        new WorkflowVersionSummary(
            versionNumber,
            message,
            publishedAt,
            new PublishedBy(new UserId(publishedById), publishedByName),
            isLive));
  }

  private WorkflowVersionDetail mapVersionDetail(ResultSet rs, int rowNum) throws SQLException {
    int versionNumber = rs.getInt("version_number");
    String message = rs.getString("message");
    Instant publishedAt = rs.getObject("published_at", OffsetDateTime.class).toInstant();
    UUID publishedById = rs.getObject("published_by", UUID.class);
    String publishedByName = rs.getString("published_by_name");
    boolean isLive = rs.getBoolean("is_live");
    String graphJsonText = rs.getString("graph");
    return new WorkflowVersionDetail(
        versionNumber,
        message,
        publishedAt,
        new PublishedBy(new UserId(publishedById), publishedByName),
        isLive,
        graphJson.fromJson(graphJsonText));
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

    Integer publishedVersionNumber = rs.getObject("published_version_number", Integer.class);
    PublishedInfo publishedInfo = null;
    if (publishedVersionNumber != null) {
      Instant publishedAt = rs.getObject("published_at", OffsetDateTime.class).toInstant();
      UUID publishedById = rs.getObject("published_by", UUID.class);
      String publishedByName = rs.getString("published_by_name");
      boolean hasUnpublishedChanges = rs.getBoolean("has_unpublished_changes");
      String publishedGraphJson = rs.getString("published_graph");
      List<NodeId> webhookNodeIds = List.of();
      if (publishedGraphJson != null) {
        WorkflowGraph publishedGraph = graphJson.fromJson(publishedGraphJson);
        webhookNodeIds =
            publishedGraph.nodes().stream()
                .filter(n -> n.type() == NodeType.WEBHOOK_TRIGGER)
                .map(Node::id)
                .toList();
      }
      publishedInfo =
          new PublishedInfo(
              publishedVersionNumber,
              publishedAt,
              new PublishedBy(new UserId(publishedById), publishedByName),
              hasUnpublishedChanges,
              webhookNodeIds);
    }

    return new Workflow(
        new WorkflowId(id),
        new WorkspaceId(workspaceId),
        name,
        graphJson.fromJson(draftGraphJson),
        revision,
        new UserId(createdBy),
        createdAt.toInstant(),
        updatedAt.toInstant(),
        publishedInfo);
  }

  private static WorkflowSummary mapSummary(ResultSet rs, int rowNum) throws SQLException {
    UUID id = rs.getObject("id", UUID.class);
    String name = rs.getString("name");
    OffsetDateTime updatedAt = rs.getObject("updated_at", OffsetDateTime.class);
    Integer publishedVersionNumber = rs.getObject("published_version_number", Integer.class);
    return new WorkflowSummary(
        new WorkflowId(id), name, updatedAt.toInstant(), publishedVersionNumber);
  }

  private record LockedDraftRow(
      String draftGraphJson, long draftRevision, UUID publishedVersionId) {}

  private record InsertedVersionRow(
      UUID id, int versionNumber, String message, Instant publishedAt) {}
}
