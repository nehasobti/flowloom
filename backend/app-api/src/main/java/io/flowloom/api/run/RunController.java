package io.flowloom.api.run;

import io.flowloom.api.expression.ExpressionValidationException;
import io.flowloom.api.security.AuthenticatedUser;
import io.flowloom.api.workflow.GraphMappingError;
import io.flowloom.api.workflow.InvalidGraphPayloadException;
import io.flowloom.api.workflow.PayloadTooLargeException;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.engine.run.NodeExecutionStatus;
import io.flowloom.expression.EvaluationContext;
import io.flowloom.expression.template.TemplateResolver;
import io.flowloom.persistence.run.JsonMapCodec;
import io.flowloom.security.identity.FieldViolation;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.run.NodeExecutionRecord;
import io.flowloom.security.run.RunId;
import io.flowloom.security.run.RunNotFoundException;
import io.flowloom.security.run.RunService;
import io.flowloom.security.run.StartedRun;
import io.flowloom.security.run.WorkflowRunDetail;
import io.flowloom.security.run.WorkflowRunSummary;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workflow.WorkflowNotFoundException;
import io.flowloom.security.workflow.WorkflowService;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceNotFoundException;
import jakarta.servlet.http.HttpServletRequest;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/v1/workspaces/{workspaceId}/workflows/{workflowId}/runs")
public class RunController {

  public static final int MAX_PAYLOAD_BODY_BYTES = 256 * 1024;
  public static final int MAX_PREVIEW_TEXTS = 20;
  public static final int MAX_PREVIEW_TEXT_LENGTH = 10_000;
  private static final int READ_BUFFER_SIZE = 8192;

  private final RunService runService;
  private final WorkflowService workflowService;
  private final ObjectMapper objectMapper;

  public RunController(
      RunService runService, WorkflowService workflowService, ObjectMapper objectMapper) {
    this.runService = Objects.requireNonNull(runService, "runService must not be null");
    this.workflowService =
        Objects.requireNonNull(workflowService, "workflowService must not be null");
    this.objectMapper = Objects.requireNonNull(objectMapper, "objectMapper must not be null");
  }

  @PostMapping
  public ResponseEntity<StartRunResponse> start(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @PathVariable("workflowId") String workflowIdRaw,
      HttpServletRequest request)
      throws IOException {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    WorkflowId workflowId = parseWorkflowId(workflowIdRaw);

    byte[] body = readBoundedBody(request, MAX_PAYLOAD_BODY_BYTES);
    Map<String, Object> payload = parsePayload(body);

    StartedRun started = runService.startManualRun(userId, workspaceId, workflowId, payload);
    URI location =
        URI.create(
            "/api/v1/workspaces/"
                + workspaceId.value()
                + "/workflows/"
                + workflowId.value()
                + "/runs/"
                + started.id().value());
    return ResponseEntity.accepted()
        .location(location)
        .body(new StartRunResponse(started.id().value(), started.status().databaseValue()));
  }

  @GetMapping
  public RunListResponse list(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @PathVariable("workflowId") String workflowIdRaw) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    WorkflowId workflowId = parseWorkflowId(workflowIdRaw);

    List<RunSummaryResponse> items =
        runService.listRuns(userId, workspaceId, workflowId).stream()
            .map(RunController::toSummary)
            .toList();
    return new RunListResponse(items);
  }

  @GetMapping("/{runId}")
  public RunDetailResponse get(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @PathVariable("workflowId") String workflowIdRaw,
      @PathVariable("runId") String runIdRaw) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    WorkflowId workflowId = parseWorkflowId(workflowIdRaw);
    RunId runId = parseRunId(runIdRaw);

    WorkflowRunDetail detail = runService.getRun(userId, workspaceId, workflowId, runId);
    return toDetail(detail);
  }

  @PostMapping(
      value = "/{runId}/preview",
      consumes = MediaType.APPLICATION_JSON_VALUE,
      produces = MediaType.APPLICATION_JSON_VALUE)
  public PreviewRunExpressionsResponse preview(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @PathVariable("workflowId") String workflowIdRaw,
      @PathVariable("runId") String runIdRaw,
      @RequestBody PreviewRunExpressionsRequest request) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    WorkflowId workflowId = parseWorkflowId(workflowIdRaw);
    RunId runId = parseRunId(runIdRaw);

    validatePreviewRequest(request);

    WorkflowRunDetail detail = runService.getRun(userId, workspaceId, workflowId, runId);
    NodeExecutionRecord targetNode =
        detail.nodes().stream()
            .filter(rec -> rec.nodeId().value().equals(request.nodeId()))
            .findFirst()
            .orElseThrow(RunNotFoundException::new);

    WorkflowGraph currentGraph =
        workflowService.get(userId, workspaceId, workflowId).workflow().graph();

    Map<String, Map<String, Object>> nodeOutputs = new LinkedHashMap<>();
    Map<String, Object> triggerOutput = Map.of();
    for (NodeExecutionRecord rec : detail.nodes()) {
      if (rec.status() == NodeExecutionStatus.SUCCEEDED && rec.output() != null) {
        String currentName = currentGraph.node(rec.nodeId()).map(Node::name).orElse(rec.name());
        nodeOutputs.put(currentName, rec.output());
        if (rec.type().isTrigger() && triggerOutput.isEmpty()) {
          triggerOutput = rec.output();
        }
      }
    }

    Instant startedAt = detail.startedAt() != null ? detail.startedAt() : detail.createdAt();
    EvaluationContext ctx =
        TemplateResolver.buildContext(
            targetNode.input() != null ? targetNode.input() : Map.of(),
            nodeOutputs,
            triggerOutput,
            detail.id().value(),
            startedAt,
            Clock.systemUTC());

    List<PreviewExpressionItemResponse> results = new ArrayList<>(request.texts().size());
    for (String text : request.texts()) {
      switch (TemplateResolver.resolveTemplate(text, ctx)) {
        case TemplateResolver.ValueResult.Ok(Object value) ->
            results.add(PreviewExpressionItemResponse.Ok.of(value));
        case TemplateResolver.ValueResult.Error(String message) ->
            results.add(PreviewExpressionItemResponse.Failure.of(message));
      }
    }
    return new PreviewRunExpressionsResponse(results);
  }

  private static void validatePreviewRequest(PreviewRunExpressionsRequest request) {
    List<FieldViolation> violations = new ArrayList<>();
    if (request == null || request.nodeId() == null || request.nodeId().isBlank()) {
      violations.add(new FieldViolation("nodeId", "required", "nodeId is required"));
    }
    if (request == null || request.texts() == null) {
      violations.add(new FieldViolation("texts", "required", "texts is required"));
    } else if (request.texts().size() > MAX_PREVIEW_TEXTS) {
      violations.add(
          new FieldViolation(
              "texts",
              "too_many_texts",
              "At most " + MAX_PREVIEW_TEXTS + " texts may be previewed per request"));
    } else {
      for (int i = 0; i < request.texts().size(); i++) {
        String text = request.texts().get(i);
        if (text == null) {
          violations.add(
              new FieldViolation("texts[" + i + "]", "invalid_text", "Each text must be a string"));
        } else if (text.length() > MAX_PREVIEW_TEXT_LENGTH) {
          violations.add(
              new FieldViolation(
                  "texts[" + i + "]",
                  "text_too_long",
                  "Each text must be at most " + MAX_PREVIEW_TEXT_LENGTH + " characters"));
        }
      }
    }
    if (!violations.isEmpty()) {
      throw new ExpressionValidationException(violations);
    }
  }

  private Map<String, Object> parsePayload(byte[] body) {
    if (body.length == 0) {
      return Map.of();
    }
    JsonNode root;
    try {
      root = objectMapper.readTree(body);
    } catch (JacksonException ex) {
      throw new InvalidGraphPayloadException(
          List.of(new GraphMappingError("$", "Request body must be valid JSON")));
    }
    if (root == null || root.isNull()) {
      return Map.of();
    }
    if (!root.isObject()) {
      throw new InvalidGraphPayloadException(
          List.of(new GraphMappingError("$", "Request body must be a JSON object")));
    }
    JsonNode payloadNode = root.get("payload");
    if (payloadNode == null || payloadNode.isNull()) {
      return Map.of();
    }
    if (!payloadNode.isObject()) {
      throw new InvalidGraphPayloadException(
          List.of(new GraphMappingError("payload", "Must be a JSON object")));
    }
    return JsonMapCodec.fromJsonNode(payloadNode);
  }

  private static byte[] readBoundedBody(HttpServletRequest request, int maxBytes)
      throws IOException {
    long contentLength = request.getContentLengthLong();
    if (contentLength > maxBytes) {
      throw new PayloadTooLargeException(maxBytes);
    }
    ByteArrayOutputStream out =
        new ByteArrayOutputStream(contentLength > 0 ? (int) contentLength : 1024);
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

  private static RunId parseRunId(String raw) {
    try {
      return new RunId(UUID.fromString(raw));
    } catch (IllegalArgumentException ex) {
      throw new RunNotFoundException();
    }
  }

  private static RunSummaryResponse toSummary(WorkflowRunSummary summary) {
    return new RunSummaryResponse(
        summary.id().value(),
        summary.status().databaseValue(),
        summary.createdAt(),
        summary.startedAt(),
        summary.finishedAt(),
        summary.versionNumber());
  }

  private static RunDetailResponse toDetail(WorkflowRunDetail detail) {
    RunErrorDetail error =
        detail.errorCode() == null
            ? null
            : new RunErrorDetail(detail.errorCode(), detail.errorMessage());
    List<NodeExecutionResponse> nodes =
        detail.nodes().stream().map(RunController::toNodeResponse).toList();
    return new RunDetailResponse(
        detail.id().value(),
        detail.workflowId().value(),
        detail.status().databaseValue(),
        detail.triggerType(),
        detail.versionNumber(),
        detail.payload(),
        detail.createdAt(),
        detail.startedAt(),
        detail.finishedAt(),
        error,
        nodes);
  }

  private static NodeExecutionResponse toNodeResponse(NodeExecutionRecord record) {
    RunErrorDetail error =
        record.errorCode() == null
            ? null
            : new RunErrorDetail(record.errorCode(), record.errorMessage());
    return new NodeExecutionResponse(
        record.nodeId().value(),
        record.name(),
        record.type().wireName(),
        record.status().databaseValue(),
        record.attempt(),
        record.input(),
        record.output(),
        record.outputPort(),
        error,
        record.startedAt(),
        record.finishedAt());
  }
}
