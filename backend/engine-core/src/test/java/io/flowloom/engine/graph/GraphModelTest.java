package io.flowloom.engine.graph;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class GraphModelTest {

  @Test
  void nodeIdAcceptsValidCharactersUpTo64() {
    String sixtyFour = "a".repeat(64);
    assertEquals(sixtyFour, new NodeId(sixtyFour).value());
    assertEquals("node_1-A", new NodeId("node_1-A").value());
  }

  @ParameterizedTest
  @ValueSource(strings = {"", "   ", "bad space", "bad.dot", "bad/slash", "ümlaut"})
  void nodeIdRejectsInvalidValues(String invalid) {
    assertThrows(IllegalArgumentException.class, () -> new NodeId(invalid));
  }

  @Test
  void nodeIdRejectsOver64CharactersAndNull() {
    assertThrows(NullPointerException.class, () -> new NodeId(null));
    assertThrows(IllegalArgumentException.class, () -> new NodeId("a".repeat(65)));
  }

  @Test
  void nodeTypeMetadataAndWireNames() {
    assertTrue(NodeType.MANUAL_TRIGGER.isTrigger());
    assertEquals(0, NodeType.MANUAL_TRIGGER.inputCount());
    assertEquals(List.of("main"), NodeType.MANUAL_TRIGGER.outputs());
    assertEquals(Optional.of(NodeType.MANUAL_TRIGGER), NodeType.fromWireName("manualTrigger"));

    assertTrue(NodeType.WEBHOOK_TRIGGER.isTrigger());
    assertEquals(0, NodeType.WEBHOOK_TRIGGER.inputCount());
    assertEquals(List.of("main"), NodeType.WEBHOOK_TRIGGER.outputs());
    assertEquals(Optional.of(NodeType.WEBHOOK_TRIGGER), NodeType.fromWireName("webhookTrigger"));

    assertFalse(NodeType.IF.isTrigger());
    assertEquals(1, NodeType.IF.inputCount());
    assertEquals(List.of("true", "false"), NodeType.IF.outputs());
    assertEquals(Optional.of(NodeType.IF), NodeType.fromWireName("if"));

    assertFalse(NodeType.SET.isTrigger());
    assertEquals(1, NodeType.SET.inputCount());
    assertEquals(List.of("main"), NodeType.SET.outputs());
    assertEquals(Optional.of(NodeType.SET), NodeType.fromWireName("set"));

    assertFalse(NodeType.HTTP_REQUEST.isTrigger());
    assertEquals(1, NodeType.HTTP_REQUEST.inputCount());
    assertEquals(List.of("main"), NodeType.HTTP_REQUEST.outputs());
    assertEquals(Optional.of(NodeType.HTTP_REQUEST), NodeType.fromWireName("httpRequest"));

    assertEquals(Optional.empty(), NodeType.fromWireName(null));
    assertEquals(Optional.empty(), NodeType.fromWireName("unknown"));
  }

  @Test
  void nodeAndWorkflowGraphAreDefensivelyCopiedAndProvideLookups() {
    Map<String, Object> params = new HashMap<>();
    params.put("url", "https://example.com");
    Node trigger =
        new Node(new NodeId("t1"), NodeType.MANUAL_TRIGGER, "Start", params, new Position(0, 0));
    params.put("url", "mutated");

    assertEquals("https://example.com", trigger.parameters().get("url"));
    assertThrows(UnsupportedOperationException.class, () -> trigger.parameters().put("k", "v"));

    Node setNode =
        new Node(new NodeId("n1"), NodeType.SET, "Set Fields", Map.of(), new Position(100, 0));
    Edge edge = new Edge(trigger.id(), "main", setNode.id());

    List<Node> mutableNodes = new ArrayList<>(List.of(trigger, setNode));
    List<Edge> mutableEdges = new ArrayList<>(List.of(edge));
    WorkflowGraph graph = new WorkflowGraph(mutableNodes, mutableEdges);
    mutableNodes.clear();
    mutableEdges.clear();

    assertEquals(2, graph.nodes().size());
    assertEquals(1, graph.edges().size());
    assertEquals(Optional.of(trigger), graph.node(new NodeId("t1")));
    assertEquals(Optional.empty(), graph.node(new NodeId("missing")));
    assertEquals(List.of(edge), graph.outgoingEdges(trigger.id()));
    assertEquals(List.of(), graph.incomingEdges(trigger.id()));
    assertEquals(List.of(edge), graph.incomingEdges(setNode.id()));
    assertEquals(List.of(), graph.outgoingEdges(setNode.id()));
  }
}
