package io.flowloom.security.workflow;

import io.flowloom.engine.graph.GraphValidator;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.security.identity.FieldViolation;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.run.RunInvalidWorkflowException;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.Permission;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceNotFoundException;
import io.flowloom.security.workspace.WorkspacePolicy;
import io.flowloom.security.workspace.WorkspaceRepository;
import java.util.List;
import java.util.Objects;

public final class WorkflowService {

  public static final int MAX_NAME_CODE_POINTS = 100;
  public static final int MAX_PUBLISH_MESSAGE_CODE_POINTS = 500;
  public static final int DEFAULT_VERSIONS_LIMIT = 20;
  public static final int MIN_VERSIONS_LIMIT = 1;
  public static final int MAX_VERSIONS_LIMIT = 50;

  private final WorkspaceRepository workspaceRepository;
  private final WorkflowRepository workflowRepository;
  private final GraphValidator graphValidator;

  public WorkflowService(
      WorkspaceRepository workspaceRepository,
      WorkflowRepository workflowRepository,
      GraphValidator graphValidator) {
    this.workspaceRepository =
        Objects.requireNonNull(workspaceRepository, "workspaceRepository must not be null");
    this.workflowRepository =
        Objects.requireNonNull(workflowRepository, "workflowRepository must not be null");
    this.graphValidator = Objects.requireNonNull(graphValidator, "graphValidator must not be null");
  }

  public WorkflowWithErrors create(UserId userId, WorkspaceId workspaceId, String rawName) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");

    requirePermission(userId, workspaceId, Permission.WORKFLOW_EDIT);
    String name = validateName(rawName);
    WorkflowGraph emptyGraph = new WorkflowGraph(List.of(), List.of());
    Workflow created =
        workflowRepository.create(new NewWorkflow(workspaceId, name, emptyGraph, userId));
    return new WorkflowWithErrors(
        created, WorkflowValidation.validate(graphValidator, created.graph()));
  }

  public List<WorkflowSummary> list(UserId userId, WorkspaceId workspaceId) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");

    requirePermission(userId, workspaceId, Permission.WORKFLOW_VIEW);
    return workflowRepository.listByWorkspace(workspaceId);
  }

  public WorkflowWithErrors get(UserId userId, WorkspaceId workspaceId, WorkflowId workflowId) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");

    requirePermission(userId, workspaceId, Permission.WORKFLOW_VIEW);
    Workflow workflow =
        workflowRepository
            .find(workspaceId, workflowId)
            .orElseThrow(WorkflowNotFoundException::new);
    return new WorkflowWithErrors(
        workflow, WorkflowValidation.validate(graphValidator, workflow.graph()));
  }

  public WorkflowWithErrors saveDraft(
      UserId userId,
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      String rawName,
      WorkflowGraph graph,
      long expectedRevision) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");
    Objects.requireNonNull(graph, "graph must not be null");

    requirePermission(userId, workspaceId, Permission.WORKFLOW_EDIT);
    String name = validateName(rawName);

    SaveWorkflowResult result =
        workflowRepository.saveDraft(workspaceId, workflowId, name, graph, expectedRevision);
    return switch (result) {
      case SaveWorkflowResult.Saved(Workflow saved) ->
          new WorkflowWithErrors(saved, WorkflowValidation.validate(graphValidator, saved.graph()));
      case SaveWorkflowResult.NotFound() -> throw new WorkflowNotFoundException();
      case SaveWorkflowResult.StaleRevision(long currentRevision) ->
          throw new WorkflowRevisionConflictException(currentRevision);
    };
  }

  public PublishedWorkflowVersion publish(
      UserId userId,
      WorkspaceId workspaceId,
      WorkflowId workflowId,
      long expectedRevision,
      String rawMessage) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");

    requirePermission(userId, workspaceId, Permission.WORKFLOW_EDIT);
    String message = validatePublishMessage(rawMessage);

    PublishWorkflowResult result =
        workflowRepository.publish(
            workspaceId,
            workflowId,
            expectedRevision,
            message,
            userId,
            graph -> WorkflowValidation.validate(graphValidator, graph));

    return switch (result) {
      case PublishWorkflowResult.Published(PublishedWorkflowVersion version) -> version;
      case PublishWorkflowResult.NotFound() -> throw new WorkflowNotFoundException();
      case PublishWorkflowResult.StaleRevision(long currentRevision) ->
          throw new WorkflowRevisionConflictException(currentRevision);
      case PublishWorkflowResult.NothingToPublish() ->
          throw new WorkflowNothingToPublishException();
      case PublishWorkflowResult.InvalidWorkflow(var errors) ->
          throw new RunInvalidWorkflowException(errors);
    };
  }

  private void requirePermission(UserId userId, WorkspaceId workspaceId, Permission permission) {
    Membership membership =
        workspaceRepository
            .findMembership(workspaceId, userId)
            .orElseThrow(WorkspaceNotFoundException::new);
    if (!WorkspacePolicy.allows(membership.role(), permission)) {
      throw new WorkflowForbiddenException();
    }
  }

  public WorkflowVersionList listVersions(
      UserId userId, WorkspaceId workspaceId, WorkflowId workflowId, int limit, Integer before) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");

    if (limit < MIN_VERSIONS_LIMIT || limit > MAX_VERSIONS_LIMIT) {
      throw new WorkflowValidationException(
          List.of(
              new FieldViolation(
                  "limit",
                  "invalid_limit",
                  "Limit must be between " + MIN_VERSIONS_LIMIT + " and " + MAX_VERSIONS_LIMIT)));
    }
    if (before != null && before < 1) {
      throw new WorkflowValidationException(
          List.of(
              new FieldViolation(
                  "before", "invalid_before", "Before must be a positive version number")));
    }

    requirePermission(userId, workspaceId, Permission.WORKFLOW_VIEW);
    return workflowRepository
        .listVersions(workspaceId, workflowId, limit, before)
        .orElseThrow(WorkflowNotFoundException::new);
  }

  public WorkflowVersionDetail getVersion(
      UserId userId, WorkspaceId workspaceId, WorkflowId workflowId, int versionNumber) {
    Objects.requireNonNull(userId, "userId must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(workflowId, "workflowId must not be null");

    requirePermission(userId, workspaceId, Permission.WORKFLOW_VIEW);
    if (versionNumber < 1) {
      throw new WorkflowVersionNotFoundException();
    }
    return workflowRepository
        .findVersion(workspaceId, workflowId, versionNumber)
        .orElseThrow(WorkflowVersionNotFoundException::new);
  }

  private static String validateName(String rawName) {
    if (rawName == null) {
      throw invalidName();
    }
    String trimmed = rawName.trim();
    int codePoints = trimmed.codePointCount(0, trimmed.length());
    if (codePoints < 1 || codePoints > MAX_NAME_CODE_POINTS || containsIsoControl(trimmed)) {
      throw invalidName();
    }
    return trimmed;
  }

  private static String validatePublishMessage(String rawMessage) {
    if (rawMessage == null) {
      return null;
    }
    String trimmed = rawMessage.trim();
    if (trimmed.isEmpty()) {
      return null;
    }
    int codePoints = trimmed.codePointCount(0, trimmed.length());
    if (codePoints > MAX_PUBLISH_MESSAGE_CODE_POINTS || containsDisallowedPublishControl(trimmed)) {
      throw new WorkflowValidationException(
          List.of(
              new FieldViolation(
                  "message",
                  "invalid_message",
                  "Publish message must be at most "
                      + MAX_PUBLISH_MESSAGE_CODE_POINTS
                      + " characters and contain no control characters")));
    }
    return trimmed;
  }

  private static boolean containsDisallowedPublishControl(String value) {
    return value
        .codePoints()
        .anyMatch(cp -> Character.isISOControl(cp) && cp != '\n' && cp != '\r');
  }

  private static boolean containsIsoControl(String value) {
    return value.codePoints().anyMatch(Character::isISOControl);
  }

  private static WorkflowValidationException invalidName() {
    return new WorkflowValidationException(
        List.of(
            new FieldViolation(
                "name", "invalid_name", "Workflow name must be between 1 and 100 characters")));
  }
}
