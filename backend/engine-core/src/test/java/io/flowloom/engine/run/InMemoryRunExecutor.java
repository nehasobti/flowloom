package io.flowloom.engine.run;

import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.WorkflowGraph;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Queue;

final class InMemoryRunExecutor {

  @FunctionalInterface
  interface StepRunner {
    StepOutput execute(Node node, Map<String, Object> input);
  }

  record StepOutput(String outputPort, Map<String, Object> output) {}

  record ExecutionTrace(List<NodeId> executionOrder, Map<NodeId, Map<String, Object>> outputs) {}

  ExecutionTrace run(
      WorkflowGraph graph, Map<String, Object> triggerPayload, StepRunner stepRunner) {
    Objects.requireNonNull(graph, "graph must not be null");
    Objects.requireNonNull(triggerPayload, "triggerPayload must not be null");
    Objects.requireNonNull(stepRunner, "stepRunner must not be null");

    Queue<ScheduledNode> queue = new ArrayDeque<>();
    for (NodeId startId : RunPlanner.startNodes(graph)) {
      queue.add(new ScheduledNode(startId, triggerPayload));
    }

    List<NodeId> order = new ArrayList<>();
    Map<NodeId, Map<String, Object>> outputs = new LinkedHashMap<>();

    while (!queue.isEmpty()) {
      ScheduledNode next = queue.poll();
      Node node =
          graph
              .node(next.nodeId())
              .orElseThrow(() -> new IllegalStateException("Missing node: " + next.nodeId()));
      StepOutput result = stepRunner.execute(node, next.input());
      order.add(node.id());
      outputs.put(node.id(), result.output());

      for (NodeId childId : RunPlanner.nextNodes(graph, node.id(), result.outputPort())) {
        queue.add(new ScheduledNode(childId, result.output()));
      }
    }

    return new ExecutionTrace(List.copyOf(order), Map.copyOf(outputs));
  }

  private record ScheduledNode(NodeId nodeId, Map<String, Object> input) {}
}
