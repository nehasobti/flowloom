package io.flowloom.api.workflow;

import io.flowloom.api.security.AuthenticatedUser;
import io.flowloom.engine.graph.GraphError;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.persistence.workflow.WorkflowGraphJson;
import io.flowloom.security.identity.FieldViolation;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workflow.PublishedInfo;
import io.flowloom.security.workflow.PublishedWorkflowVersion;
import io.flowloom.security.workflow.Workflow;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workflow.WorkflowNotFoundException;
import io.flowloom.security.workflow.WorkflowService;
import io.flowloom.security.workflow.WorkflowSummary;
import io.flowloom.security.workflow.WorkflowValidationException;
import io.flowloom.security.workflow.WorkflowVersionDetail;
import io.flowloom.security.workflow.WorkflowVersionList;
import io.flowloom.security.workflow.WorkflowVersionNotFoundException;
import io.flowloom.security.workflow.WorkflowVersionSummary;
import io.flowloom.security.workflow.WorkflowWithErrors;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceNotFoundException;
import jakarta.servlet.http.HttpServletRequest;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/workspaces/{workspaceId}/workflows")
public class WorkflowController {

  public static final int MAX_DRAFT_BODY_BYTES = 1024 * 1024;
  private static final int READ_BUFFER_SIZE = 8192;

  private final WorkflowService workflowService;
  private final WorkflowGraphJson graphJson;
  private final StrictWorkflowDraftParser draftParser;

  public WorkflowController(
      WorkflowService workflowService,
      WorkflowGraphJson graphJson,
      StrictWorkflowDraftParser draftParser) {
    this.workflowService =
        Objects.requireNonNull(workflowService, "workflowService must not be null");
    this.graphJson = Objects.requireNonNull(graphJson, "graphJson must not be null");
    this.draftParser = Objects.requireNonNull(draftParser, "draftParser must not be null");
  }

  @PostMapping
  public ResponseEntity<WorkflowResponse> create(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @RequestBody CreateWorkflowRequest request) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    WorkflowWithErrors created = workflowService.create(userId, workspaceId, request.name());
    WorkflowResponse body = toResponse(created);
    URI location =
        URI.create("/api/v1/workspaces/" + workspaceId.value() + "/workflows/" + body.id());
    return ResponseEntity.created(location).body(body);
  }

  @GetMapping
  public WorkflowListResponse list(
      @AuthenticationPrincipal Jwt jwt, @PathVariable("workspaceId") String workspaceIdRaw) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    List<WorkflowSummaryResponse> items =
        workflowService.list(userId, workspaceId).stream()
            .map(WorkflowController::toSummaryResponse)
            .toList();
    return new WorkflowListResponse(items);
  }

  @GetMapping("/{workflowId}")
  public WorkflowResponse get(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @PathVariable("workflowId") String workflowIdRaw) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    WorkflowId workflowId = parseWorkflowId(workflowIdRaw);
    return toResponse(workflowService.get(userId, workspaceId, workflowId));
  }

  @PutMapping(value = "/{workflowId}", consumes = MediaType.APPLICATION_JSON_VALUE)
  public WorkflowResponse saveDraft(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @PathVariable("workflowId") String workflowIdRaw,
      HttpServletRequest request)
      throws IOException {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    WorkflowId workflowId = parseWorkflowId(workflowIdRaw);

    byte[] body = readBoundedBody(request, MAX_DRAFT_BODY_BYTES);
    StrictWorkflowDraftParser.ParsedDraftRequest parsed = draftParser.parse(body);

    WorkflowWithErrors saved =
        workflowService.saveDraft(
            userId, workspaceId, workflowId, parsed.name(), parsed.graph(), parsed.revision());
    return toResponse(saved);
  }

  @PostMapping(value = "/{workflowId}/publish", consumes = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<PublishWorkflowResponse> publish(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @PathVariable("workflowId") String workflowIdRaw,
      @RequestBody PublishWorkflowRequest request) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    WorkflowId workflowId = parseWorkflowId(workflowIdRaw);

    if (request == null || request.revision() == null || request.revision() <= 0) {
      throw new WorkflowValidationException(
          List.of(new FieldViolation("revision", "invalid_revision", "Revision must be positive")));
    }

    PublishedWorkflowVersion published =
        workflowService.publish(
            userId, workspaceId, workflowId, request.revision(), request.message());
    PublishWorkflowResponse body =
        new PublishWorkflowResponse(
            published.versionNumber(),
            published.message(),
            published.publishedAt(),
            new PublishedByResponse(
                published.publishedBy().id().value(), published.publishedBy().displayName()));
    return ResponseEntity.status(201).body(body);
  }

  private static byte[] readBoundedBody(HttpServletRequest request, int maxBytes)
      throws IOException {
    long contentLength = request.getContentLengthLong();
    if (contentLength > maxBytes) {
      throw new PayloadTooLargeException(maxBytes);
    }

    ByteArrayOutputStream out =
        new ByteArrayOutputStream(contentLength > 0 ? (int) contentLength : 4096);
    byte[] buffer = new byte[READ_BUFFER_SIZE];
    int total = 0;
    try (InputStream in = request.getInputStream()) {
      int read;
      while ((read = in.read(buffer)) != -1) {
        total += read;
        if (total > maxBytes) {
          throw new PayloadTooLargeException(maxBytes);
        }
        out.write(buffer, 0, read);
      }
    }
    return out.toByteArray();
  }

  private static WorkspaceId parseWorkspaceId(String raw) {
    try {
      return new WorkspaceId(UUID.fromString(raw));
    } catch (IllegalArgumentException ex) {
      throw new WorkspaceNotFoundException();
    }
  }

  private static WorkflowId parseWorkflowId(String raw) {
    try {
      return new WorkflowId(UUID.fromString(raw));
    } catch (IllegalArgumentException ex) {
      throw new WorkflowNotFoundException();
    }
  }

  @GetMapping("/{workflowId}/versions")
  public WorkflowVersionListResponse listVersions(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String rawWorkspaceId,
      @PathVariable("workflowId") String rawWorkflowId,
      @RequestParam(name = "limit", required = false) String rawLimit,
      @RequestParam(name = "before", required = false) String rawBefore) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(rawWorkspaceId);
    WorkflowId workflowId = parseWorkflowId(rawWorkflowId);
    int limit = parseLimit(rawLimit);
    Integer before = parseBefore(rawBefore);

    WorkflowVersionList list =
        workflowService.listVersions(userId, workspaceId, workflowId, limit, before);
    List<WorkflowVersionSummaryResponse> items =
        list.items().stream().map(WorkflowController::toVersionSummaryResponse).toList();
    return new WorkflowVersionListResponse(items, list.nextBefore());
  }

  @GetMapping("/{workflowId}/versions/{versionNumber}")
  public WorkflowVersionDetailResponse getVersion(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String rawWorkspaceId,
      @PathVariable("workflowId") String rawWorkflowId,
      @PathVariable("versionNumber") String rawVersionNumber) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(rawWorkspaceId);
    WorkflowId workflowId = parseWorkflowId(rawWorkflowId);
    int versionNumber = parseVersionNumber(rawVersionNumber);

    WorkflowVersionDetail detail =
        workflowService.getVersion(userId, workspaceId, workflowId, versionNumber);
    return new WorkflowVersionDetailResponse(
        detail.versionNumber(),
        detail.message(),
        detail.publishedAt(),
        new PublishedByResponse(
            detail.publishedBy().id().value(), detail.publishedBy().displayName()),
        detail.isLive(),
        graphJson.toJsonNode(detail.graph()));
  }

  private static int parseLimit(String rawLimit) {
    if (rawLimit == null || rawLimit.isEmpty()) {
      return WorkflowService.DEFAULT_VERSIONS_LIMIT;
    }
    try {
      int parsed = Integer.parseInt(rawLimit);
      if (parsed < WorkflowService.MIN_VERSIONS_LIMIT
          || parsed > WorkflowService.MAX_VERSIONS_LIMIT) {
        throw invalidLimit();
      }
      return parsed;
    } catch (NumberFormatException ex) {
      throw invalidLimit();
    }
  }

  private static WorkflowValidationException invalidLimit() {
    return new WorkflowValidationException(
        List.of(
            new FieldViolation(
                "limit",
                "invalid_limit",
                "Limit must be an integer between "
                    + WorkflowService.MIN_VERSIONS_LIMIT
                    + " and "
                    + WorkflowService.MAX_VERSIONS_LIMIT)));
  }

  private static Integer parseBefore(String rawBefore) {
    if (rawBefore == null || rawBefore.isEmpty()) {
      return null;
    }
    try {
      int parsed = Integer.parseInt(rawBefore);
      if (parsed < 1) {
        throw invalidBefore();
      }
      return parsed;
    } catch (NumberFormatException ex) {
      throw invalidBefore();
    }
  }

  private static WorkflowValidationException invalidBefore() {
    return new WorkflowValidationException(
        List.of(
            new FieldViolation("before", "invalid_before", "Before must be a positive integer")));
  }

  private static int parseVersionNumber(String rawVersionNumber) {
    try {
      int parsed = Integer.parseInt(rawVersionNumber);
      if (parsed < 1) {
        throw new WorkflowVersionNotFoundException();
      }
      return parsed;
    } catch (NumberFormatException ex) {
      throw new WorkflowVersionNotFoundException();
    }
  }

  private static WorkflowVersionSummaryResponse toVersionSummaryResponse(
      WorkflowVersionSummary summary) {
    return new WorkflowVersionSummaryResponse(
        summary.versionNumber(),
        summary.message(),
        summary.publishedAt(),
        new PublishedByResponse(
            summary.publishedBy().id().value(), summary.publishedBy().displayName()),
        summary.isLive());
  }

  private WorkflowResponse toResponse(WorkflowWithErrors workflowWithErrors) {
    Workflow wf = workflowWithErrors.workflow();
    List<GraphErrorResponse> errors =
        workflowWithErrors.errors().stream().map(WorkflowController::toErrorResponse).toList();
    PublishedWorkflowInfoResponse publishedResponse = toPublishedInfoResponse(wf.published());
    return new WorkflowResponse(
        wf.id().value(),
        wf.workspaceId().value(),
        wf.name(),
        wf.revision(),
        graphJson.toJsonNode(wf.graph()),
        errors,
        wf.createdAt(),
        wf.updatedAt(),
        publishedResponse);
  }

  private static PublishedWorkflowInfoResponse toPublishedInfoResponse(PublishedInfo published) {
    if (published == null) {
      return null;
    }
    return new PublishedWorkflowInfoResponse(
        published.versionNumber(),
        published.publishedAt(),
        new PublishedByResponse(
            published.publishedBy().id().value(), published.publishedBy().displayName()),
        published.hasUnpublishedChanges(),
        published.webhookNodeIds().stream().map(NodeId::value).toList());
  }

  private static WorkflowSummaryResponse toSummaryResponse(WorkflowSummary summary) {
    return new WorkflowSummaryResponse(
        summary.id().value(),
        summary.name(),
        summary.updatedAt(),
        summary.publishedVersionNumber());
  }

  private static GraphErrorResponse toErrorResponse(GraphError error) {
    return new GraphErrorResponse(
        error.code().name(),
        error.nodeId() == null ? null : error.nodeId().value(),
        error.message());
  }
}
