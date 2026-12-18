package io.flowloom.engine.graph;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Queue;
import java.util.Set;

public final class GraphValidator {

  public static final int MAX_NODES = 500;
  public static final int MAX_EDGES = 2000;
  public static final int MAX_NODE_NAME_CODE_POINTS = 100;

  private static final Comparator<GraphError> ERROR_ORDER =
      Comparator.comparing(GraphError::code)
          .thenComparing(GraphError::nodeId, Comparator.nullsFirst(Comparator.naturalOrder()))
          .thenComparing(GraphError::message);

  public List<GraphError> validate(WorkflowGraph graph) {
    Objects.requireNonNull(graph, "graph must not be null");

    if (graph.nodes().size() > MAX_NODES || graph.edges().size() > MAX_EDGES) {
      return List.of(
          new GraphError(
              GraphErrorCode.TOO_LARGE,
              null,
              "Graph exceeds maximum size (" + MAX_NODES + " nodes, " + MAX_EDGES + " edges)"));
    }

    List<GraphError> errors = new ArrayList<>();
    if (graph.nodes().isEmpty()) {
      errors.add(
          new GraphError(GraphErrorCode.EMPTY_GRAPH, null, "Graph must contain at least one node"));
    }

    Map<NodeId, Node> nodesById = new LinkedHashMap<>();
    Set<NodeId> reportedDuplicateIds = new HashSet<>();
    Set<String> seenNames = new HashSet<>();
    boolean hasTrigger = false;

    for (Node node : graph.nodes()) {
      if (nodesById.containsKey(node.id())) {
        if (reportedDuplicateIds.add(node.id())) {
          errors.add(
              new GraphError(
                  GraphErrorCode.DUPLICATE_NODE_ID,
                  node.id(),
                  "Duplicate node id: " + node.id().value()));
        }
      } else {
        nodesById.put(node.id(), node);
      }

      if (node.type().isTrigger()) {
        hasTrigger = true;
      }

      String trimmedName = node.name().trim();
      int codePoints = node.name().codePointCount(0, node.name().length());
      if (trimmedName.isEmpty() || codePoints > MAX_NODE_NAME_CODE_POINTS) {
        errors.add(
            new GraphError(
                GraphErrorCode.INVALID_NODE_NAME,
                node.id(),
                "Node name must be non-blank and at most "
                    + MAX_NODE_NAME_CODE_POINTS
                    + " characters"));
      } else {
        String normalizedName = trimmedName.toLowerCase(Locale.ROOT);
        if (!seenNames.add(normalizedName)) {
          errors.add(
              new GraphError(
                  GraphErrorCode.DUPLICATE_NODE_NAME,
                  node.id(),
                  "Duplicate node name: " + trimmedName));
        }
      }
    }

    if (!graph.nodes().isEmpty() && !hasTrigger) {
      errors.add(
          new GraphError(
              GraphErrorCode.NO_TRIGGER, null, "Workflow must contain at least one trigger node"));
    }

    List<Edge> validEdges = new ArrayList<>();
    Set<Edge> seenEdges = new HashSet<>();
    Map<NodeId, Integer> incomingCounts = new HashMap<>();

    for (Edge edge : graph.edges()) {
      Node sourceNode = nodesById.get(edge.source());
      Node targetNode = nodesById.get(edge.target());
      boolean broken = false;

      if (sourceNode == null) {
        errors.add(
            new GraphError(
                GraphErrorCode.EDGE_UNKNOWN_SOURCE,
                edge.source(),
                "Edge references unknown source node: " + edge.source().value()));
        broken = true;
      }

      if (targetNode == null) {
        errors.add(
            new GraphError(
                GraphErrorCode.EDGE_UNKNOWN_TARGET,
                edge.target(),
                "Edge references unknown target node: " + edge.target().value()));
        broken = true;
      }

      if (sourceNode != null && !sourceNode.type().outputs().contains(edge.sourceOutput())) {
        errors.add(
            new GraphError(
                GraphErrorCode.EDGE_UNKNOWN_OUTPUT,
                edge.source(),
                "Unknown output '"
                    + edge.sourceOutput()
                    + "' for node type "
                    + sourceNode.type().wireName()));
        broken = true;
      }

      if (targetNode != null && targetNode.type().isTrigger()) {
        errors.add(
            new GraphError(
                GraphErrorCode.EDGE_INTO_TRIGGER,
                edge.target(),
                "Trigger node cannot have incoming edges: " + edge.target().value()));
        broken = true;
      }

      if (edge.source().equals(edge.target())) {
        errors.add(
            new GraphError(
                GraphErrorCode.SELF_LOOP,
                edge.source(),
                "Node cannot connect to itself: " + edge.source().value()));
        broken = true;
      }

      if (!seenEdges.add(edge)) {
        errors.add(
            new GraphError(
                GraphErrorCode.DUPLICATE_EDGE,
                edge.source(),
                "Duplicate edge from "
                    + edge.source().value()
                    + ":"
                    + edge.sourceOutput()
                    + " to "
                    + edge.target().value()));
        broken = true;
      }

      if (!broken) {
        validEdges.add(edge);
        incomingCounts.merge(edge.target(), 1, Integer::sum);
      }
    }

    for (Node node : nodesById.values()) {
      if (!node.type().isTrigger()
          && incomingCounts.getOrDefault(node.id(), 0) > node.type().inputCount()) {
        errors.add(
            new GraphError(
                GraphErrorCode.TOO_MANY_INPUTS,
                node.id(),
                "Node accepts at most " + node.type().inputCount() + " incoming edge(s)"));
      }
    }

    Map<NodeId, List<NodeId>> adjacency = buildAdjacency(nodesById.keySet(), validEdges);

    for (NodeId cycleNode : findNodesInCycles(nodesById.keySet(), adjacency)) {
      errors.add(
          new GraphError(
              GraphErrorCode.CYCLE, cycleNode, "Node is part of a cycle: " + cycleNode.value()));
    }

    Set<NodeId> reachable = findReachableFromTriggers(nodesById, adjacency);
    for (Node node : nodesById.values()) {
      if (!node.type().isTrigger() && !reachable.contains(node.id())) {
        errors.add(
            new GraphError(
                GraphErrorCode.UNREACHABLE_NODE,
                node.id(),
                "Node is not reachable from any trigger: " + node.id().value()));
      }
    }

    errors.sort(ERROR_ORDER);
    return List.copyOf(errors);
  }

  private static Map<NodeId, List<NodeId>> buildAdjacency(
      Set<NodeId> nodeIds, List<Edge> validEdges) {
    Map<NodeId, List<NodeId>> adjacency = new LinkedHashMap<>();
    for (NodeId id : nodeIds) {
      adjacency.put(id, new ArrayList<>());
    }
    for (Edge edge : validEdges) {
      adjacency.get(edge.source()).add(edge.target());
    }
    return adjacency;
  }

  private static Set<NodeId> findNodesInCycles(
      Set<NodeId> nodeIds, Map<NodeId, List<NodeId>> adjacency) {
    TarjanScc tarjan = new TarjanScc(adjacency);
    for (NodeId id : nodeIds) {
      tarjan.visitIfUnvisited(id);
    }
    return tarjan.cycleNodes;
  }

  private static Set<NodeId> findReachableFromTriggers(
      Map<NodeId, Node> nodesById, Map<NodeId, List<NodeId>> adjacency) {
    Set<NodeId> visited = new HashSet<>();
    Queue<NodeId> queue = new ArrayDeque<>();
    for (Node node : nodesById.values()) {
      if (node.type().isTrigger()) {
        visited.add(node.id());
        queue.add(node.id());
      }
    }
    while (!queue.isEmpty()) {
      NodeId current = queue.poll();
      for (NodeId next : adjacency.getOrDefault(current, List.of())) {
        if (visited.add(next)) {
          queue.add(next);
        }
      }
    }
    return visited;
  }

  private static final class TarjanScc {
    private final Map<NodeId, List<NodeId>> adjacency;
    private final Map<NodeId, Integer> indexByNode = new HashMap<>();
    private final Map<NodeId, Integer> lowLinkByNode = new HashMap<>();
    private final Set<NodeId> onStack = new HashSet<>();
    private final Deque<NodeId> stack = new ArrayDeque<>();
    private final Set<NodeId> cycleNodes = new LinkedHashSet<>();
    private int currentIndex = 0;

    private TarjanScc(Map<NodeId, List<NodeId>> adjacency) {
      this.adjacency = adjacency;
    }

    private void visitIfUnvisited(NodeId node) {
      if (!indexByNode.containsKey(node)) {
        strongConnect(node);
      }
    }

    private void strongConnect(NodeId v) {
      indexByNode.put(v, currentIndex);
      lowLinkByNode.put(v, currentIndex);
      currentIndex++;
      stack.push(v);
      onStack.add(v);

      for (NodeId w : adjacency.getOrDefault(v, List.of())) {
        if (!indexByNode.containsKey(w)) {
          strongConnect(w);
          lowLinkByNode.put(v, Math.min(lowLinkByNode.get(v), lowLinkByNode.get(w)));
        } else if (onStack.contains(w)) {
          lowLinkByNode.put(v, Math.min(lowLinkByNode.get(v), indexByNode.get(w)));
        }
      }

      if (Objects.equals(lowLinkByNode.get(v), indexByNode.get(v))) {
        List<NodeId> component = new ArrayList<>();
        NodeId w;
        do {
          w = stack.pop();
          onStack.remove(w);
          component.add(w);
        } while (!w.equals(v));

        if (component.size() > 1) {
          cycleNodes.addAll(component);
        }
      }
    }
  }
}
