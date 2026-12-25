package io.flowloom.api.run;

import io.flowloom.api.security.AuthenticatedUser;
import io.flowloom.api.workflow.GraphMappingError;
import io.flowloom.api.workflow.InvalidGraphPayloadException;
import io.flowloom.api.workflow.PayloadTooLargeException;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.persistence.run.JsonMapCodec;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.run.RunId;
import io.flowloom.security.run.RunNotFoundException;
import io.flowloom.security.run.RunService;
import io.flowloom.security.run.StartedRun;
import io.flowloom.security.run.StepNotFoundException;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workflow.WorkflowNotFoundException;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceNotFoundException;
import jakarta.servlet.http.HttpServletRequest;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/v1/workspaces/{workspaceId}/workflows/{workflowId}/steps/{nodeId}/test")
public class StepTestController {

  private static final int READ_BUFFER_SIZE = 8192;

  private final RunService runService;
  private final ObjectMapper objectMapper;

  public StepTestController(RunService runService, ObjectMapper objectMapper) {
    this.runService = Objects.requireNonNull(runService, "runService must not be null");
    this.objectMapper = Objects.requireNonNull(objectMapper, "objectMapper must not be null");
  }

  @PostMapping
  public ResponseEntity<StartRunResponse> testStep(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @PathVariable("workflowId") String workflowIdRaw,
      @PathVariable("nodeId") String nodeIdRaw,
      HttpServletRequest request)
      throws IOException {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    WorkflowId workflowId = parseWorkflowId(workflowIdRaw);
    NodeId nodeId = parseNodeId(nodeIdRaw);

    byte[] body = readBoundedBody(request, RunController.MAX_PAYLOAD_BODY_BYTES);
    ParsedStepTestBody parsed = parseBody(body);

    StartedRun started =
        runService.startStepTest(
            userId, workspaceId, workflowId, nodeId, parsed.input(), parsed.sourceRunId());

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

  private ParsedStepTestBody parseBody(byte[] body) {
    if (body.length == 0) {
      return new ParsedStepTestBody(Map.of(), null);
    }
    JsonNode root;
    try {
      root = objectMapper.readTree(body);
    } catch (JacksonException ex) {
      throw new InvalidGraphPayloadException(
          List.of(new GraphMappingError("$", "Request body must be valid JSON")));
    }
    if (root == null || root.isNull()) {
      return new ParsedStepTestBody(Map.of(), null);
    }
    if (!root.isObject()) {
      throw new InvalidGraphPayloadException(
          List.of(new GraphMappingError("$", "Request body must be a JSON object")));
    }

    Map<String, Object> input = Map.of();
    JsonNode inputNode = root.get("input");
    if (inputNode != null && !inputNode.isNull()) {
      if (!inputNode.isObject()) {
        throw new InvalidGraphPayloadException(
            List.of(new GraphMappingError("input", "Must be a JSON object")));
      }
      input = JsonMapCodec.fromJsonNode(inputNode);
    }

    RunId sourceRunId = null;
    JsonNode sourceNode = root.get("sourceRunId");
    if (sourceNode != null && !sourceNode.isNull()) {
      if (!sourceNode.isString()) {
        throw new InvalidGraphPayloadException(
            List.of(new GraphMappingError("sourceRunId", "Must be a UUID string or null")));
      }
      String rawUuid = sourceNode.stringValue();
      if (!rawUuid.isBlank()) {
        try {
          sourceRunId = new RunId(UUID.fromString(rawUuid));
        } catch (IllegalArgumentException ex) {
          throw new RunNotFoundException();
        }
      }
    }

    return new ParsedStepTestBody(input, sourceRunId);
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

  private static NodeId parseNodeId(String raw) {
    try {
      return new NodeId(raw);
    } catch (IllegalArgumentException ex) {
      throw new StepNotFoundException();
    }
  }

  private record ParsedStepTestBody(Map<String, Object> input, RunId sourceRunId) {}
}
