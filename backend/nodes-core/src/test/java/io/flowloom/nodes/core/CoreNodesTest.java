package io.flowloom.nodes.core;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.node.NodeContext;
import io.flowloom.node.NodeResult;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class CoreNodesTest {

  private final ManualTriggerNode manualNode = new ManualTriggerNode();
  private final SetNode setNode = new SetNode();
  private final IfNode ifNode = new IfNode();

  private static NodeContext ctx(
      NodeType type, Map<String, Object> params, Map<String, Object> input) {
    Node node = new Node(new NodeId("n1"), type, "Test", params, new Position(0, 0));
    return new NodeContext(node, input, UUID.randomUUID(), 1);
  }

  @Test
  void manualTriggerOutputsInputOnMainPort() {
    Map<String, Object> payload = Map.of("lead", "Alice", "score", 90);
    NodeResult result = manualNode.execute(ctx(NodeType.MANUAL_TRIGGER, Map.of(), payload));
    assertEquals(new NodeResult.Success("main", payload), result);
  }

  @Test
  void setNodeMergesValuesWithKeepInputTrueAndFalse() {
    Map<String, Object> input = Map.of("a", 1, "b", 2);
    NodeResult keepResult =
        setNode.execute(ctx(NodeType.SET, Map.of("values", Map.of("b", 20, "c", 30)), input));
    assertEquals(new NodeResult.Success("main", Map.of("a", 1, "b", 20, "c", 30)), keepResult);

    NodeResult dropResult =
        setNode.execute(
            ctx(NodeType.SET, Map.of("values", Map.of("c", 30), "keepInput", false), input));
    assertEquals(new NodeResult.Success("main", Map.of("c", 30)), dropResult);
  }

  @Test
  void setNodeRejectsInvalidParameters() {
    NodeResult missingValues = setNode.execute(ctx(NodeType.SET, Map.of(), Map.of()));
    assertTrue(missingValues instanceof NodeResult.Failure);
    NodeResult.Failure f1 = (NodeResult.Failure) missingValues;
    assertEquals("invalid_parameters", f1.code());
    assertFalse(f1.retryable());
    assertTrue(f1.message().contains("values"));

    NodeResult badKeepInput =
        setNode.execute(
            ctx(NodeType.SET, Map.of("values", Map.of(), "keepInput", "yes"), Map.of()));
    assertTrue(badKeepInput instanceof NodeResult.Failure);
    NodeResult.Failure f2 = (NodeResult.Failure) badKeepInput;
    assertEquals("invalid_parameters", f2.code());
    assertFalse(f2.retryable());
    assertTrue(f2.message().contains("keepInput"));
  }

  @Test
  void ifNodeEvaluatesAllOperatorsNestedPathsAndNumberComparisons() {
    Map<String, Object> lead = new LinkedHashMap<>();
    lead.put("score", new BigDecimal("85.0"));
    lead.put("tier", "enterprise");
    lead.put("nullable", null);
    Map<String, Object> input = Map.of("lead", lead);

    // equals (BigDecimal vs Long numeric equality)
    assertEquals(
        new NodeResult.Success("true", input),
        ifNode.execute(
            ctx(
                NodeType.IF,
                Map.of("path", "lead.score", "operator", "equals", "value", 85L),
                input)));
    // number vs string is NOT equal
    assertEquals(
        new NodeResult.Success("false", input),
        ifNode.execute(
            ctx(
                NodeType.IF,
                Map.of("path", "lead.score", "operator", "equals", "value", "85"),
                input)));

    // notEquals
    assertEquals(
        new NodeResult.Success("true", input),
        ifNode.execute(
            ctx(
                NodeType.IF,
                Map.of("path", "lead.tier", "operator", "notEquals", "value", "free"),
                input)));
    assertEquals(
        new NodeResult.Success("false", input),
        ifNode.execute(
            ctx(
                NodeType.IF,
                Map.of("path", "lead.tier", "operator", "notEquals", "value", "enterprise"),
                input)));

    // greaterThan / lessThan
    assertEquals(
        new NodeResult.Success("true", input),
        ifNode.execute(
            ctx(
                NodeType.IF,
                Map.of("path", "lead.score", "operator", "greaterThan", "value", 80),
                input)));
    assertEquals(
        new NodeResult.Success("false", input),
        ifNode.execute(
            ctx(
                NodeType.IF,
                Map.of("path", "lead.score", "operator", "lessThan", "value", 80),
                input)));
    // greaterThan/lessThan on non-numbers -> false
    assertEquals(
        new NodeResult.Success("false", input),
        ifNode.execute(
            ctx(
                NodeType.IF,
                Map.of("path", "lead.tier", "operator", "greaterThan", "value", 10),
                input)));
    assertEquals(
        new NodeResult.Success("false", input),
        ifNode.execute(
            ctx(
                NodeType.IF,
                Map.of("path", "lead.score", "operator", "lessThan", "value", "999"),
                input)));

    // exists / notExists / missing path
    assertEquals(
        new NodeResult.Success("true", input),
        ifNode.execute(ctx(NodeType.IF, Map.of("path", "lead.tier", "operator", "exists"), input)));
    assertEquals(
        new NodeResult.Success("false", input),
        ifNode.execute(
            ctx(NodeType.IF, Map.of("path", "lead.missing.deep", "operator", "exists"), input)));
    assertEquals(
        new NodeResult.Success("true", input),
        ifNode.execute(
            ctx(NodeType.IF, Map.of("path", "lead.missing.deep", "operator", "notExists"), input)));
    assertEquals(
        new NodeResult.Success("true", input),
        ifNode.execute(
            ctx(NodeType.IF, Map.of("path", "lead.nullable", "operator", "notExists"), input)));
  }

  @Test
  void ifNodeRejectsInvalidParameters() {
    NodeResult badPath =
        ifNode.execute(ctx(NodeType.IF, Map.of("path", "a..b", "operator", "exists"), Map.of()));
    assertTrue(badPath instanceof NodeResult.Failure);
    assertEquals("invalid_parameters", ((NodeResult.Failure) badPath).code());
    assertTrue(((NodeResult.Failure) badPath).message().contains("path"));

    NodeResult badOp =
        ifNode.execute(ctx(NodeType.IF, Map.of("path", "a", "operator", "regex"), Map.of()));
    assertTrue(badOp instanceof NodeResult.Failure);
    assertEquals("invalid_parameters", ((NodeResult.Failure) badOp).code());
    assertTrue(((NodeResult.Failure) badOp).message().contains("operator"));

    NodeResult missingVal =
        ifNode.execute(ctx(NodeType.IF, Map.of("path", "a", "operator", "equals"), Map.of()));
    assertTrue(missingVal instanceof NodeResult.Failure);
    assertEquals("invalid_parameters", ((NodeResult.Failure) missingVal).code());
    assertTrue(((NodeResult.Failure) missingVal).message().contains("value"));
  }
}
