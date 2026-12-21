package io.flowloom.api.workflow;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.persistence.workflow.WorkflowGraphJson;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

public final class StrictWorkflowDraftParser {

  private static final Set<String> TOP_LEVEL_FIELDS = Set.of("name", "revision", "graph");
  private static final Set<String> GRAPH_FIELDS = Set.of("nodes", "edges");
  private static final Set<String> NODE_FIELDS =
      Set.of("id", "type", "name", "parameters", "position");
  private static final Set<String> POSITION_FIELDS = Set.of("x", "y");
  private static final Set<String> EDGE_FIELDS = Set.of("source", "sourceOutput", "target");

  public record ParsedDraftRequest(String name, long revision, WorkflowGraph graph) {}

  private final ObjectMapper objectMapper;

  public StrictWorkflowDraftParser(ObjectMapper objectMapper) {
    this.objectMapper = objectMapper;
  }

  public ParsedDraftRequest parse(byte[] body) {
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

    List<GraphMappingError> errors = new ArrayList<>();
    checkUnknownFields(root, TOP_LEVEL_FIELDS, "", errors);

    String name = readRequiredString(root, "name", "name", errors);
    Long revision = readRequiredLong(root, "revision", "revision", errors);
    WorkflowGraph graph = readGraph(root.get("graph"), errors);

    if (!errors.isEmpty()) {
      throw new InvalidGraphPayloadException(errors);
    }
    return new ParsedDraftRequest(name, revision, graph);
  }

  public WorkflowGraph parseGraph(JsonNode graphNode) {
    List<GraphMappingError> errors = new ArrayList<>();
    WorkflowGraph graph = readGraph(graphNode, errors);
    if (!errors.isEmpty() || graph == null) {
      throw new InvalidGraphPayloadException(errors);
    }
    return graph;
  }

  private static WorkflowGraph readGraph(JsonNode graphNode, List<GraphMappingError> errors) {
    if (graphNode == null || graphNode.isNull()) {
      errors.add(new GraphMappingError("graph", "Field is required"));
      return null;
    }
    if (!graphNode.isObject()) {
      errors.add(new GraphMappingError("graph", "Must be a JSON object"));
      return null;
    }

    checkUnknownFields(graphNode, GRAPH_FIELDS, "graph", errors);

    List<Node> nodes = readNodes(graphNode.get("nodes"), errors);
    List<Edge> edges = readEdges(graphNode.get("edges"), errors);

    if (!errors.isEmpty()) {
      return null;
    }
    return new WorkflowGraph(nodes, edges);
  }

  private static List<Node> readNodes(JsonNode nodesNode, List<GraphMappingError> errors) {
    if (nodesNode == null || nodesNode.isNull()) {
      errors.add(new GraphMappingError("nodes", "Field is required"));
      return List.of();
    }
    if (!nodesNode.isArray()) {
      errors.add(new GraphMappingError("nodes", "Must be a JSON array"));
      return List.of();
    }

    List<Node> nodes = new ArrayList<>(nodesNode.size());
    for (int i = 0; i < nodesNode.size(); i++) {
      String basePath = "nodes[" + i + "]";
      JsonNode nodeObj = nodesNode.get(i);
      if (nodeObj == null || !nodeObj.isObject()) {
        errors.add(new GraphMappingError(basePath, "Must be a JSON object"));
        continue;
      }

      checkUnknownFields(nodeObj, NODE_FIELDS, basePath, errors);

      NodeId id = readNodeId(nodeObj, "id", basePath + ".id", errors);
      NodeType type = readNodeType(nodeObj, basePath + ".type", errors);
      String name = readRequiredString(nodeObj, "name", basePath + ".name", errors);
      Map<String, Object> parameters = readParameters(nodeObj, basePath + ".parameters", errors);
      Position position = readPosition(nodeObj.get("position"), basePath + ".position", errors);

      if (id != null && type != null && name != null && parameters != null && position != null) {
        nodes.add(new Node(id, type, name, parameters, position));
      }
    }
    return nodes;
  }

  private static List<Edge> readEdges(JsonNode edgesNode, List<GraphMappingError> errors) {
    if (edgesNode == null || edgesNode.isNull()) {
      errors.add(new GraphMappingError("edges", "Field is required"));
      return List.of();
    }
    if (!edgesNode.isArray()) {
      errors.add(new GraphMappingError("edges", "Must be a JSON array"));
      return List.of();
    }

    List<Edge> edges = new ArrayList<>(edgesNode.size());
    for (int i = 0; i < edgesNode.size(); i++) {
      String basePath = "edges[" + i + "]";
      JsonNode edgeObj = edgesNode.get(i);
      if (edgeObj == null || !edgeObj.isObject()) {
        errors.add(new GraphMappingError(basePath, "Must be a JSON object"));
        continue;
      }

      checkUnknownFields(edgeObj, EDGE_FIELDS, basePath, errors);

      NodeId source = readNodeId(edgeObj, "source", basePath + ".source", errors);
      String sourceOutput =
          readRequiredString(edgeObj, "sourceOutput", basePath + ".sourceOutput", errors);
      NodeId target = readNodeId(edgeObj, "target", basePath + ".target", errors);

      if (source != null && sourceOutput != null && target != null) {
        edges.add(new Edge(source, sourceOutput, target));
      }
    }
    return edges;
  }

  private static NodeId readNodeId(
      JsonNode parent, String field, String path, List<GraphMappingError> errors) {
    String raw = readRequiredString(parent, field, path, errors);
    if (raw == null) {
      return null;
    }
    try {
      return new NodeId(raw);
    } catch (IllegalArgumentException ex) {
      errors.add(new GraphMappingError(path, "Must be 1..64 characters matching [A-Za-z0-9_-]"));
      return null;
    }
  }

  private static NodeType readNodeType(
      JsonNode parent, String path, List<GraphMappingError> errors) {
    String raw = readRequiredString(parent, "type", path, errors);
    if (raw == null) {
      return null;
    }
    Optional<NodeType> parsed = NodeType.fromWireName(raw);
    if (parsed.isEmpty()) {
      errors.add(new GraphMappingError(path, "Unknown node type: " + raw));
      return null;
    }
    return parsed.get();
  }

  private static Map<String, Object> readParameters(
      JsonNode parent, String path, List<GraphMappingError> errors) {
    JsonNode node = parent.get("parameters");
    if (node == null || node.isNull()) {
      errors.add(new GraphMappingError(path, "Field is required"));
      return null;
    }
    if (!node.isObject()) {
      errors.add(new GraphMappingError(path, "Must be a JSON object"));
      return null;
    }
    return WorkflowGraphJson.readParameters(node);
  }

  private static Position readPosition(
      JsonNode posNode, String path, List<GraphMappingError> errors) {
    if (posNode == null || posNode.isNull()) {
      errors.add(new GraphMappingError(path, "Field is required"));
      return null;
    }
    if (!posNode.isObject()) {
      errors.add(new GraphMappingError(path, "Must be a JSON object"));
      return null;
    }
    checkUnknownFields(posNode, POSITION_FIELDS, path, errors);
    Double x = readRequiredDouble(posNode, "x", path + ".x", errors);
    Double y = readRequiredDouble(posNode, "y", path + ".y", errors);
    if (x == null || y == null) {
      return null;
    }
    return new Position(x, y);
  }

  private static String readRequiredString(
      JsonNode parent, String field, String path, List<GraphMappingError> errors) {
    JsonNode node = parent.get(field);
    if (node == null || node.isNull()) {
      errors.add(new GraphMappingError(path, "Field is required"));
      return null;
    }
    if (!node.isString()) {
      errors.add(new GraphMappingError(path, "Must be a string"));
      return null;
    }
    return node.asString();
  }

  private static Long readRequiredLong(
      JsonNode parent, String field, String path, List<GraphMappingError> errors) {
    JsonNode node = parent.get(field);
    if (node == null || node.isNull()) {
      errors.add(new GraphMappingError(path, "Field is required"));
      return null;
    }
    if (!node.isIntegralNumber() || !node.canConvertToLong()) {
      errors.add(new GraphMappingError(path, "Must be an integer"));
      return null;
    }
    return node.longValue();
  }

  private static Double readRequiredDouble(
      JsonNode parent, String field, String path, List<GraphMappingError> errors) {
    JsonNode node = parent.get(field);
    if (node == null || node.isNull()) {
      errors.add(new GraphMappingError(path, "Field is required"));
      return null;
    }
    if (!node.isNumber()) {
      errors.add(new GraphMappingError(path, "Must be a number"));
      return null;
    }
    double val = node.doubleValue();
    if (!Double.isFinite(val)) {
      errors.add(new GraphMappingError(path, "Must be a finite number"));
      return null;
    }
    return val;
  }

  private static void checkUnknownFields(
      JsonNode objectNode, Set<String> allowed, String prefix, List<GraphMappingError> errors) {
    for (String field : objectNode.propertyNames()) {
      if (!allowed.contains(field)) {
        String path = prefix.isEmpty() ? field : prefix + "." + field;
        errors.add(new GraphMappingError(path, "Unknown field"));
      }
    }
  }
}
