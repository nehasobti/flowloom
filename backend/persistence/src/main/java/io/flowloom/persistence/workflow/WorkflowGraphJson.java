package io.flowloom.persistence.workflow;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.engine.graph.WorkflowGraph;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

public final class WorkflowGraphJson {

  private final ObjectMapper objectMapper;

  public WorkflowGraphJson() {
    this(JsonMapper.builder().build());
  }

  public WorkflowGraphJson(ObjectMapper objectMapper) {
    this.objectMapper = Objects.requireNonNull(objectMapper, "objectMapper must not be null");
  }

  public String toJson(WorkflowGraph graph) {
    Objects.requireNonNull(graph, "graph must not be null");
    return objectMapper.writeValueAsString(toJsonNode(graph));
  }

  public ObjectNode toJsonNode(WorkflowGraph graph) {
    Objects.requireNonNull(graph, "graph must not be null");
    ObjectNode root = objectMapper.createObjectNode();

    ArrayNode nodesArray = root.putArray("nodes");
    for (Node node : graph.nodes()) {
      ObjectNode nodeObj = nodesArray.addObject();
      nodeObj.put("id", node.id().value());
      nodeObj.put("type", node.type().wireName());
      nodeObj.put("name", node.name());
      nodeObj.set("parameters", toParameterObject(node.parameters()));
      ObjectNode posObj = nodeObj.putObject("position");
      posObj.put("x", node.position().x());
      posObj.put("y", node.position().y());
    }

    ArrayNode edgesArray = root.putArray("edges");
    for (Edge edge : graph.edges()) {
      ObjectNode edgeObj = edgesArray.addObject();
      edgeObj.put("source", edge.source().value());
      edgeObj.put("sourceOutput", edge.sourceOutput());
      edgeObj.put("target", edge.target().value());
    }

    return root;
  }

  public WorkflowGraph fromJson(String json) {
    Objects.requireNonNull(json, "json must not be null");
    JsonNode root = objectMapper.readTree(json);
    if (root == null || !root.isObject()) {
      throw new IllegalArgumentException("Stored workflow graph must be a JSON object");
    }

    JsonNode nodesNode = root.get("nodes");
    JsonNode edgesNode = root.get("edges");
    if (nodesNode == null || !nodesNode.isArray() || edgesNode == null || !edgesNode.isArray()) {
      throw new IllegalArgumentException(
          "Stored workflow graph must contain nodes and edges arrays");
    }

    List<Node> nodes = new ArrayList<>(nodesNode.size());
    for (JsonNode n : nodesNode) {
      NodeId id = new NodeId(n.get("id").asString());
      String wireType = n.get("type").asString();
      NodeType type =
          NodeType.fromWireName(wireType)
              .orElseThrow(
                  () -> new IllegalArgumentException("Unknown stored node type: " + wireType));
      String name = n.get("name").asString();
      Map<String, Object> parameters = readParameters(n.get("parameters"));
      JsonNode pos = n.get("position");
      Position position = new Position(pos.get("x").asDouble(), pos.get("y").asDouble());
      nodes.add(new Node(id, type, name, parameters, position));
    }

    List<Edge> edges = new ArrayList<>(edgesNode.size());
    for (JsonNode e : edgesNode) {
      edges.add(
          new Edge(
              new NodeId(e.get("source").asString()),
              e.get("sourceOutput").asString(),
              new NodeId(e.get("target").asString())));
    }

    return new WorkflowGraph(nodes, edges);
  }

  private ObjectNode toParameterObject(Map<String, Object> parameters) {
    ObjectNode obj = objectMapper.createObjectNode();
    for (Map.Entry<String, Object> entry : parameters.entrySet()) {
      obj.set(entry.getKey(), objectMapper.valueToTree(entry.getValue()));
    }
    return obj;
  }

  public static Map<String, Object> readParameters(JsonNode node) {
    if (node == null || !node.isObject()) {
      throw new IllegalArgumentException("parameters must be a JSON object");
    }
    Map<String, Object> result = new LinkedHashMap<>();
    for (Map.Entry<String, JsonNode> entry : node.properties()) {
      result.put(entry.getKey(), toJavaValue(entry.getValue()));
    }
    return Collections.unmodifiableMap(result);
  }

  private static Object toJavaValue(JsonNode node) {
    if (node == null || node.isNull()) {
      return null;
    }
    if (node.isString()) {
      return node.asString();
    }
    if (node.isBoolean()) {
      return node.asBoolean();
    }
    if (node.isIntegralNumber()) {
      if (node.canConvertToInt()) {
        return node.intValue();
      }
      if (node.canConvertToLong()) {
        return node.longValue();
      }
      return node.bigIntegerValue();
    }
    if (node.isFloatingPointNumber()) {
      return node.doubleValue();
    }
    if (node.isArray()) {
      List<Object> list = new ArrayList<>(node.size());
      for (JsonNode item : node) {
        list.add(toJavaValue(item));
      }
      return Collections.unmodifiableList(list);
    }
    if (node.isObject()) {
      return readParameters(node);
    }
    return node.asString();
  }
}
