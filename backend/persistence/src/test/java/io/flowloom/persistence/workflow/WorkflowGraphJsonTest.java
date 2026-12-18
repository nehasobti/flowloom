package io.flowloom.persistence.workflow;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.engine.graph.WorkflowGraph;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class WorkflowGraphJsonTest {

  private final WorkflowGraphJson graphJson = new WorkflowGraphJson();

  @Test
  void roundTripsEveryNodeTypeIfBranchesAndNestedParameters() {
    Map<String, Object> httpParams = new LinkedHashMap<>();
    httpParams.put("url", "https://api.example.com/leads");
    httpParams.put("retries", 3);
    httpParams.put("timeoutSeconds", 12.5);
    httpParams.put("followRedirects", true);
    httpParams.put("body", null);
    httpParams.put("headers", Map.of("X-Team", "ops", "tags", List.of("a", "b", 1, false)));

    WorkflowGraph original =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("t1"),
                    NodeType.MANUAL_TRIGGER,
                    "Manual",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("t2"),
                    NodeType.WEBHOOK_TRIGGER,
                    "Webhook",
                    Map.of("path", "/hook"),
                    new Position(0, 120.5)),
                new Node(
                    new NodeId("if1"),
                    NodeType.IF,
                    "High Score?",
                    Map.of("condition", "score > 80"),
                    new Position(200, 0)),
                new Node(
                    new NodeId("set1"),
                    NodeType.SET,
                    "Format",
                    Map.of("fields", List.of("name", "email")),
                    new Position(400, -50)),
                new Node(
                    new NodeId("http1"),
                    NodeType.HTTP_REQUEST,
                    "Notify",
                    httpParams,
                    new Position(400, 50))),
            List.of(
                new Edge(new NodeId("t1"), "main", new NodeId("if1")),
                new Edge(new NodeId("if1"), "true", new NodeId("set1")),
                new Edge(new NodeId("if1"), "false", new NodeId("http1"))));

    String json = graphJson.toJson(original);
    assertTrue(json.contains("\"type\":\"manualTrigger\""));
    assertTrue(json.contains("\"type\":\"webhookTrigger\""));
    assertTrue(json.contains("\"type\":\"if\""));
    assertTrue(json.contains("\"type\":\"set\""));
    assertTrue(json.contains("\"type\":\"httpRequest\""));

    WorkflowGraph restored = graphJson.fromJson(json);
    assertEquals(original, restored);

    Node restoredHttp = restored.node(new NodeId("http1")).orElseThrow();
    assertNull(restoredHttp.parameters().get("body"));
    assertEquals(true, restoredHttp.parameters().get("followRedirects"));
    assertEquals(3, restoredHttp.parameters().get("retries"));
    assertEquals(12.5, restoredHttp.parameters().get("timeoutSeconds"));
  }
}
