package io.flowloom.api.expression;

import io.flowloom.api.security.AuthenticatedUser;
import io.flowloom.api.workflow.GraphMappingError;
import io.flowloom.api.workflow.InvalidGraphPayloadException;
import io.flowloom.api.workflow.PayloadTooLargeException;
import io.flowloom.api.workflow.StrictWorkflowDraftParser;
import io.flowloom.api.workflow.WorkflowController;
import io.flowloom.engine.graph.GraphValidator;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.expression.FunctionRegistry;
import io.flowloom.expression.ParseResult;
import io.flowloom.expression.Template;
import io.flowloom.expression.TemplateParser;
import io.flowloom.expression.functions.StandardFunctions;
import io.flowloom.expression.types.Type;
import io.flowloom.expression.types.TypeChecker;
import io.flowloom.expression.types.TypeDiagnostic;
import io.flowloom.expression.types.TypeEnvironment;
import io.flowloom.security.identity.FieldViolation;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workflow.StepOutputTypes;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workflow.WorkflowNotFoundException;
import io.flowloom.security.workflow.WorkflowService;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceNotFoundException;
import jakarta.servlet.http.HttpServletRequest;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.MediaType;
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
@RequestMapping("/api/v1/workspaces/{workspaceId}/workflows/{workflowId}/expressions")
public class WorkflowExpressionController {

  private static final int READ_BUFFER_SIZE = 8192;
  private static final FunctionRegistry FUNCTIONS = StandardFunctions.registry();

  private final WorkflowService workflowService;
  private final StrictWorkflowDraftParser draftParser;
  private final ObjectMapper objectMapper;

  public WorkflowExpressionController(
      WorkflowService workflowService,
      StrictWorkflowDraftParser draftParser,
      ObjectMapper objectMapper) {
    this.workflowService =
        Objects.requireNonNull(workflowService, "workflowService must not be null");
    this.draftParser = Objects.requireNonNull(draftParser, "draftParser must not be null");
    this.objectMapper = Objects.requireNonNull(objectMapper, "objectMapper must not be null");
  }

  @PostMapping(
      value = "/check",
      consumes = MediaType.APPLICATION_JSON_VALUE,
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ValidateExpressionsResponse check(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @PathVariable("workflowId") String workflowIdRaw,
      HttpServletRequest request)
      throws IOException {
    ParsedGraphRequest parsedReq =
        parseAuthorizedGraphRequest(jwt, workspaceIdRaw, workflowIdRaw, request);
    List<String> texts = parseTexts(parsedReq.root().get("texts"));

    TypeEnvironment env = environmentFor(parsedReq.graph(), parsedReq.targetNodeId());

    List<ExpressionValidationItemResponse> results = new ArrayList<>(texts.size());
    for (String text : texts) {
      if (!text.contains("{{")) {
        results.add(new ExpressionValidationItemResponse(List.of()));
        continue;
      }
      ParseResult<Template> parsed = TemplateParser.parse(text);
      if (!parsed.isOk()) {
        List<ExpressionValidationErrorResponse> syntaxErrors =
            parsed.errors().stream()
                .map(err ->
                    new ExpressionValidationErrorResponse(
                        err.span().start(), err.span().end(), err.message()))
                .toList();
        results.add(new ExpressionValidationItemResponse(syntaxErrors));
        continue;
      }

      List<TypeDiagnostic> typeErrors = TypeChecker.check(parsed.value(), env, FUNCTIONS);
      List<ExpressionValidationErrorResponse> mapped =
          typeErrors.stream()
              .map(d -> new ExpressionValidationErrorResponse(d.start(), d.end(), d.message()))
              .toList();
      results.add(new ExpressionValidationItemResponse(mapped));
    }

    return new ValidateExpressionsResponse(results);
  }

  @PostMapping(
      value = "/fields",
      consumes = MediaType.APPLICATION_JSON_VALUE,
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ExpressionFieldsResponse fields(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @PathVariable("workflowId") String workflowIdRaw,
      HttpServletRequest request)
      throws IOException {
    ParsedGraphRequest parsedReq =
        parseAuthorizedGraphRequest(jwt, workspaceIdRaw, workflowIdRaw, request);
    TypeEnvironment env = environmentFor(parsedReq.graph(), parsedReq.targetNodeId());

    ExpressionFieldShapeResponse input = toShape(env.json());
    List<ExpressionStepFieldsResponse> steps =
        env.nodeOutputsByName().entrySet().stream()
            .map(entry ->
                new ExpressionStepFieldsResponse(entry.getKey(), toShape(entry.getValue())))
            .toList();
    ExpressionFieldShapeResponse trigger = toShape(env.trigger());

    return new ExpressionFieldsResponse(input, steps, trigger);
  }

  private record ParsedGraphRequest(JsonNode root, WorkflowGraph graph, NodeId targetNodeId) {}

  private ParsedGraphRequest parseAuthorizedGraphRequest(
      Jwt jwt, String workspaceIdRaw, String workflowIdRaw, HttpServletRequest request)
      throws IOException {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    WorkflowId workflowId = parseWorkflowId(workflowIdRaw);

    // Same auth & membership check as GET workflow.
    workflowService.get(userId, workspaceId, workflowId);

    byte[] body = readBoundedBody(request, WorkflowController.MAX_DRAFT_BODY_BYTES);
    JsonNode root;
    try {
      root = objectMapper.readTree(body);
    } catch (JacksonException ex) {
      throw new InvalidGraphPayloadException(
          List.of(new GraphMappingError("$", "Request body must be valid JSON")));
    }
    if (root == null || !root.isObject()) {
      throw new InvalidGraphPayloadException(
          List.of(new GraphMappingError("$", "Request body must be a JSON object")));
    }

    WorkflowGraph graph = draftParser.parseGraph(root.get("graph"));
    if (graph.nodes().size() > GraphValidator.MAX_NODES
        || graph.edges().size() > GraphValidator.MAX_EDGES) {
      throw new ExpressionValidationException(
          List.of(
              new FieldViolation(
                  "graph", "too_large", "Workflow exceeds the maximum supported size")));
    }

    NodeId targetNodeId = parseTargetNodeId(root.get("nodeId"), graph);
    return new ParsedGraphRequest(root, graph, targetNodeId);
  }

  private static TypeEnvironment environmentFor(WorkflowGraph graph, NodeId targetNodeId) {
    Map<NodeId, StepOutputTypes.NodeTypes> typesByNode = StepOutputTypes.forGraph(graph);
    StepOutputTypes.NodeTypes targetTypes = typesByNode.get(targetNodeId);
    return targetTypes != null ? targetTypes.environment() : TypeEnvironment.empty();
  }

  private static ExpressionFieldShapeResponse toShape(Type type) {
    return switch (type) {
      case Type.Any ignored -> new ExpressionFieldShapeResponse("any", null, null);
      case Type.Null ignored -> new ExpressionFieldShapeResponse("null", null, null);
      case Type.Bool ignored -> new ExpressionFieldShapeResponse("boolean", null, null);
      case Type.Num ignored -> new ExpressionFieldShapeResponse("number", null, null);
      case Type.Str ignored -> new ExpressionFieldShapeResponse("text", null, null);
      case Type.Arr ignored -> new ExpressionFieldShapeResponse("list", null, null);
      case Type.Obj(Map<String, Type> fields, boolean open) -> {
        List<ExpressionFieldEntryResponse> entries =
            fields.entrySet().stream()
                .sorted(Map.Entry.comparingByKey())
                .map(e -> new ExpressionFieldEntryResponse(e.getKey(), toShape(e.getValue())))
                .toList();
        yield new ExpressionFieldShapeResponse("object", open, entries);
      }
    };
  }

  private static NodeId parseTargetNodeId(JsonNode nodeIdNode, WorkflowGraph graph) {
    if (nodeIdNode == null || !nodeIdNode.isString() || nodeIdNode.asString().isBlank()) {
      throw new ExpressionValidationException(
          List.of(new FieldViolation("nodeId", "required", "nodeId is required")));
    }
    NodeId nodeId;
    try {
      nodeId = new NodeId(nodeIdNode.asString());
    } catch (IllegalArgumentException ex) {
      throw new ExpressionValidationException(
          List.of(new FieldViolation("nodeId", "unknown_node", "Unknown nodeId")));
    }
    if (graph.node(nodeId).isEmpty()) {
      throw new ExpressionValidationException(
          List.of(new FieldViolation("nodeId", "unknown_node", "Node does not exist in graph")));
    }
    return nodeId;
  }

  private static List<String> parseTexts(JsonNode textsNode) {
    if (textsNode == null || !textsNode.isArray()) {
      throw new ExpressionValidationException(
          List.of(new FieldViolation("texts", "required", "texts is required")));
    }
    if (textsNode.size() > ExpressionController.MAX_TEXTS) {
      throw new ExpressionValidationException(
          List.of(
              new FieldViolation(
                  "texts",
                  "too_many_texts",
                  "At most "
                      + ExpressionController.MAX_TEXTS
                      + " texts may be validated per request")));
    }
    List<String> texts = new ArrayList<>(textsNode.size());
    List<FieldViolation> violations = new ArrayList<>();
    for (int i = 0; i < textsNode.size(); i++) {
      JsonNode item = textsNode.get(i);
      if (item == null || !item.isString()) {
        violations.add(
            new FieldViolation("texts[" + i + "]", "invalid_text", "Each text must be a string"));
      } else {
        String text = item.asString();
        if (text.length() > ExpressionController.MAX_TEXT_LENGTH) {
          violations.add(
              new FieldViolation(
                  "texts[" + i + "]",
                  "text_too_long",
                  "Each text must be at most "
                      + ExpressionController.MAX_TEXT_LENGTH
                      + " characters"));
        } else {
          texts.add(text);
        }
      }
    }
    if (!violations.isEmpty()) {
      throw new ExpressionValidationException(violations);
    }
    return texts;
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
}
