package io.flowloom.security.workflow;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.expression.types.Type;
import io.flowloom.expression.types.TypeEnvironment;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * Computes static input ({@code $json}) and output types and {@link TypeEnvironment} for every node
 * in a workflow graph. Safe on arbitrary draft graphs, including disconnected nodes or cycles.
 */
public final class StepOutputTypes {

  private static final Type WEBHOOK_OUTPUT =
      Type.closedObj(
          Map.of("body", Type.any(), "query", Type.openObj(), "headers", Type.openObj()));

  private static final Type HTTP_OUTPUT =
      Type.closedObj(
          Map.of("statusCode", Type.num(), "headers", Type.openObj(), "body", Type.any()));

  private StepOutputTypes() {}

  public record NodeTypes(Type input, Type output, TypeEnvironment environment) {
    public NodeTypes {
      Objects.requireNonNull(input, "input must not be null");
      Objects.requireNonNull(output, "output must not be null");
      Objects.requireNonNull(environment, "environment must not be null");
    }
  }

  public static Map<NodeId, NodeTypes> forGraph(WorkflowGraph graph) {
    Objects.requireNonNull(graph, "graph must not be null");

    Map<NodeId, Node> byId = new LinkedHashMap<>();
    for (Node node : graph.nodes()) {
      byId.putIfAbsent(node.id(), node);
    }

    Map<NodeId, List<NodeId>> predecessors = new LinkedHashMap<>();
    Map<NodeId, List<NodeId>> successors = new LinkedHashMap<>();
    for (NodeId id : byId.keySet()) {
      predecessors.put(id, new ArrayList<>());
      successors.put(id, new ArrayList<>());
    }
    for (Edge edge : graph.edges()) {
      if (byId.containsKey(edge.source()) && byId.containsKey(edge.target())) {
        List<NodeId> preds = predecessors.get(edge.target());
        if (!preds.contains(edge.source())) {
          preds.add(edge.source());
        }
        List<NodeId> succs = successors.get(edge.source());
        if (!succs.contains(edge.target())) {
          succs.add(edge.target());
        }
      }
    }

    // Topological order where acyclic; remaining cyclic nodes appended in declaration order.
    List<NodeId> order = evaluationOrder(byId, predecessors, successors);

    Map<NodeId, Type> inputs = new HashMap<>();
    Map<NodeId, Type> outputs = new HashMap<>();

    for (NodeId id : order) {
      Node node = byId.get(id);
      List<NodeId> preds = predecessors.get(id);
      Type input =
          preds.size() == 1 ? outputs.getOrDefault(preds.getFirst(), Type.any()) : Type.any();
      Type output = computeOutput(node, input);
      inputs.put(id, input);
      outputs.put(id, output);
    }

    Type graphTriggerType = Type.any();
    for (Node node : graph.nodes()) {
      if (node.type().isTrigger()) {
        graphTriggerType = outputs.getOrDefault(node.id(), Type.any());
        break;
      }
    }

    Map<NodeId, NodeTypes> result = new LinkedHashMap<>();
    for (Node node : graph.nodes()) {
      NodeId id = node.id();
      Set<NodeId> ancestorIds = collectAncestors(id, predecessors);
      Map<String, Type> earlierByName = new LinkedHashMap<>();
      Type triggerType = graphTriggerType;
      for (Node candidate : graph.nodes()) {
        if (ancestorIds.contains(candidate.id())) {
          Type candidateOut = outputs.getOrDefault(candidate.id(), Type.any());
          earlierByName.put(candidate.name(), candidateOut);
          if (candidate.type().isTrigger()) {
            triggerType = candidateOut;
          }
        }
      }
      Type input = inputs.getOrDefault(id, Type.any());
      Type output = outputs.getOrDefault(id, Type.any());
      TypeEnvironment env = new TypeEnvironment(input, earlierByName, triggerType);
      result.put(id, new NodeTypes(input, output, env));
    }

    return Collections.unmodifiableMap(result);
  }

  private static List<NodeId> evaluationOrder(
      Map<NodeId, Node> byId,
      Map<NodeId, List<NodeId>> predecessors,
      Map<NodeId, List<NodeId>> successors) {
    Map<NodeId, Integer> inDegree = new HashMap<>();
    Deque<NodeId> queue = new ArrayDeque<>();
    for (NodeId id : byId.keySet()) {
      int deg = predecessors.get(id).size();
      inDegree.put(id, deg);
      if (deg == 0) {
        queue.add(id);
      }
    }

    List<NodeId> order = new ArrayList<>(byId.size());
    Set<NodeId> visited = new HashSet<>();
    while (!queue.isEmpty()) {
      NodeId cur = queue.poll();
      if (!visited.add(cur)) {
        continue;
      }
      order.add(cur);
      for (NodeId next : successors.get(cur)) {
        int remaining = inDegree.get(next) - 1;
        inDegree.put(next, remaining);
        if (remaining == 0) {
          queue.add(next);
        }
      }
    }
    for (NodeId id : byId.keySet()) {
      if (visited.add(id)) {
        order.add(id);
      }
    }
    return order;
  }

  private static Set<NodeId> collectAncestors(
      NodeId target, Map<NodeId, List<NodeId>> predecessors) {
    Set<NodeId> ancestors = new HashSet<>();
    Deque<NodeId> stack = new ArrayDeque<>(predecessors.getOrDefault(target, List.of()));
    while (!stack.isEmpty()) {
      NodeId cur = stack.pop();
      if (cur.equals(target) || !ancestors.add(cur)) {
        continue;
      }
      for (NodeId pred : predecessors.getOrDefault(cur, List.of())) {
        if (!pred.equals(target) && !ancestors.contains(pred)) {
          stack.push(pred);
        }
      }
    }
    return ancestors;
  }

  private static Type computeOutput(Node node, Type input) {
    return switch (node.type()) {
      case MANUAL_TRIGGER -> Type.any();
      case WEBHOOK_TRIGGER -> WEBHOOK_OUTPUT;
      case IF -> input;
      case HTTP_REQUEST -> HTTP_OUTPUT;
      case SET -> computeSetOutput(node.parameters(), input);
    };
  }

  private static Type computeSetOutput(Map<String, Object> params, Type input) {
    boolean keepInput = true;
    Object rawKeep = params.get("keepInput");
    if (rawKeep instanceof Boolean b) {
      keepInput = b;
    }

    Map<String, Type> setFields = new LinkedHashMap<>();
    Object rawValues = params.get("values");
    if (rawValues instanceof Map<?, ?> valuesMap) {
      for (Map.Entry<?, ?> entry : valuesMap.entrySet()) {
        String key = String.valueOf(entry.getKey()).trim();
        if (!key.isEmpty()) {
          setFields.put(key, typeOfSetValue(entry.getValue()));
        }
      }
    }

    if (!keepInput) {
      return Type.closedObj(setFields);
    }

    if (input instanceof Type.Obj(Map<String, Type> inputFields, boolean inputOpen)) {
      Map<String, Type> merged = new LinkedHashMap<>(inputFields);
      merged.putAll(setFields);
      return new Type.Obj(merged, inputOpen);
    }

    return Type.openObj(setFields);
  }

  private static Type typeOfSetValue(Object value) {
    if (value == null) {
      return Type.nullType();
    }
    if (value instanceof String s) {
      return s.contains("{{") ? Type.any() : Type.str();
    }
    if (value instanceof Number) {
      return Type.num();
    }
    if (value instanceof Boolean) {
      return Type.bool();
    }
    if (value instanceof List<?>) {
      return Type.arr(Type.any());
    }
    if (value instanceof Map<?, ?>) {
      return Type.openObj();
    }
    return Type.any();
  }
}
