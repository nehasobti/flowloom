package io.flowloom.security.workflow;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.GraphError;
import io.flowloom.engine.graph.GraphErrorCode;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.expression.types.Type;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class StepOutputTypesTest {

  @Test
  void computesTypesForAllNodeTypesKeepInputBranchesAndMultiplePredecessors() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("wh"),
                    NodeType.WEBHOOK_TRIGGER,
                    "Webhook",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("order"),
                    NodeType.SET,
                    "Order",
                    Map.of(
                        "keepInput",
                        false,
                        "values",
                        Map.of(
                            "total", 5, "label", "vip", "paid", true, "dyn", "{{ $json.body.x }}")),
                    new Position(200, 0)),
                new Node(
                    new NodeId("enrich"),
                    NodeType.SET,
                    "Enrich",
                    Map.of("keepInput", true, "values", Map.of("extra", "ok")),
                    new Position(400, 0)),
                new Node(
                    new NodeId("branch"),
                    NodeType.IF,
                    "Big?",
                    Map.of("path", "total", "operator", "greaterThan", "value", 1),
                    new Position(600, 0)),
                new Node(
                    new NodeId("http"),
                    NodeType.HTTP_REQUEST,
                    "Fetch",
                    Map.of("method", "GET", "url", "https://example.com"),
                    new Position(800, 0)),
                new Node(
                    new NodeId("join"),
                    NodeType.SET,
                    "Join",
                    Map.of("keepInput", true, "values", Map.of("done", true)),
                    new Position(1000, 0))),
            List.of(
                new Edge(new NodeId("wh"), "main", new NodeId("order")),
                new Edge(new NodeId("order"), "main", new NodeId("enrich")),
                new Edge(new NodeId("enrich"), "main", new NodeId("branch")),
                new Edge(new NodeId("branch"), "true", new NodeId("http")),
                new Edge(new NodeId("branch"), "false", new NodeId("join")),
                new Edge(new NodeId("http"), "main", new NodeId("join"))));

    Map<NodeId, StepOutputTypes.NodeTypes> types = StepOutputTypes.forGraph(graph);

    // Webhook -> closed {body: Any, query: open Obj, headers: open Obj}
    Type.Obj whOut = assertInstanceOf(Type.Obj.class, types.get(new NodeId("wh")).output());
    assertFalse(whOut.open());
    assertEquals(Type.any(), whOut.fields().get("body"));
    assertTrue(assertInstanceOf(Type.Obj.class, whOut.fields().get("query")).open());
    assertTrue(assertInstanceOf(Type.Obj.class, whOut.fields().get("headers")).open());

    // Set keepInput=false -> closed Obj of values
    Type.Obj orderOut = assertInstanceOf(Type.Obj.class, types.get(new NodeId("order")).output());
    assertFalse(orderOut.open());
    assertEquals(Type.num(), orderOut.fields().get("total"));
    assertEquals(Type.str(), orderOut.fields().get("label"));
    assertEquals(Type.bool(), orderOut.fields().get("paid"));
    assertEquals(Type.any(), orderOut.fields().get("dyn"));

    // Set keepInput=true after closed Obj -> closed merged Obj
    Type.Obj enrichOut = assertInstanceOf(Type.Obj.class, types.get(new NodeId("enrich")).output());
    assertFalse(enrichOut.open());
    assertEquals(Type.num(), enrichOut.fields().get("total"));
    assertEquals(Type.str(), enrichOut.fields().get("extra"));

    // If -> same as input
    assertEquals(enrichOut, types.get(new NodeId("branch")).output());

    // HTTP -> closed {statusCode: Num, headers: open Obj, body: Any}
    Type.Obj httpOut = assertInstanceOf(Type.Obj.class, types.get(new NodeId("http")).output());
    assertFalse(httpOut.open());
    assertEquals(Type.num(), httpOut.fields().get("statusCode"));
    assertTrue(assertInstanceOf(Type.Obj.class, httpOut.fields().get("headers")).open());
    assertEquals(Type.any(), httpOut.fields().get("body"));

    // Multiple predecessors -> input is Any, so Set keepInput=true produces open Obj
    assertEquals(Type.any(), types.get(new NodeId("join")).input());
    Type.Obj joinOut = assertInstanceOf(Type.Obj.class, types.get(new NodeId("join")).output());
    assertTrue(joinOut.open());
    assertEquals(Type.bool(), joinOut.fields().get("done"));

    // Earlier steps for Order include only Webhook (not Order itself, not later steps)
    assertEquals(
        java.util.Set.of("Webhook"),
        types.get(new NodeId("order")).environment().nodeOutputsByName().keySet());
    assertTrue(
        types
            .get(new NodeId("join"))
            .environment()
            .nodeOutputsByName()
            .keySet()
            .containsAll(List.of("Webhook", "Order", "Enrich", "Big?", "Fetch")));
    assertFalse(
        types.get(new NodeId("join")).environment().nodeOutputsByName().containsKey("Join"));
  }

  @Test
  void validatorEmitsExpressionTypeErrorAndMaxOnePerField() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                new Node(
                    new NodeId("m1"),
                    NodeType.MANUAL_TRIGGER,
                    "Start",
                    Map.of(),
                    new Position(0, 0)),
                new Node(
                    new NodeId("order"),
                    NodeType.SET,
                    "Order",
                    Map.of("keepInput", false, "values", Map.of("total", 5)),
                    new Position(200, 0)),
                new Node(
                    new NodeId("reply"),
                    NodeType.SET,
                    "Reply",
                    Map.of(
                        "keepInput",
                        true,
                        "values",
                        Map.of(
                            "badField", "{{ $json.totl }} and {{ $json.other }}",
                            "okField", "{{ $json.total * 2 }}")),
                    new Position(400, 0))),
            List.of(
                new Edge(new NodeId("m1"), "main", new NodeId("order")),
                new Edge(new NodeId("order"), "main", new NodeId("reply"))));

    List<GraphError> errors = ExpressionParameterValidator.validate(graph);
    assertEquals(1, errors.size());
    assertEquals(GraphErrorCode.EXPRESSION_TYPE_ERROR, errors.getFirst().code());
    assertEquals(new NodeId("reply"), errors.getFirst().nodeId());
    assertTrue(
        errors.getFirst().message().contains("values.badField: Field 'totl' does not exist"),
        errors.getFirst().message());
  }
}
