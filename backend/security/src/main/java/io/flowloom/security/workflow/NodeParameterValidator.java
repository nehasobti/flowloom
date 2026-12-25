package io.flowloom.security.workflow;

import io.flowloom.engine.graph.GraphError;
import io.flowloom.engine.graph.GraphErrorCode;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.node.NodeDescriptor;
import io.flowloom.node.ParameterProblem;
import io.flowloom.node.ParameterSchema;
import io.flowloom.node.ParameterValidator;
import io.flowloom.nodes.core.CoreNodes;
import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Validates every step's parameters against its published {@link ParameterSchema}.
 *
 * <p>Reads only node descriptors from {@link CoreNodes}; never invokes node execution.
 */
public final class NodeParameterValidator {

  private static final Map<NodeType, ParameterSchema> SCHEMAS_BY_TYPE = buildSchemaMap();

  private NodeParameterValidator() {}

  public static List<GraphError> validate(WorkflowGraph graph) {
    Objects.requireNonNull(graph, "graph must not be null");
    List<GraphError> errors = new ArrayList<>();
    for (Node node : graph.nodes()) {
      validateNodeInto(node, errors);
    }
    return Collections.unmodifiableList(errors);
  }

  public static List<GraphError> validateNode(Node node) {
    Objects.requireNonNull(node, "node must not be null");
    List<GraphError> errors = new ArrayList<>();
    validateNodeInto(node, errors);
    return Collections.unmodifiableList(errors);
  }

  private static void validateNodeInto(Node node, List<GraphError> errors) {
    ParameterSchema schema = SCHEMAS_BY_TYPE.get(node.type());
    if (schema == null) {
      return;
    }
    List<ParameterProblem> problems = ParameterValidator.validate(schema, node.parameters());
    for (ParameterProblem problem : problems) {
      errors.add(new GraphError(GraphErrorCode.PARAMETER_INVALID, node.id(), problem.message()));
    }
  }

  private static Map<NodeType, ParameterSchema> buildSchemaMap() {
    EnumMap<NodeType, ParameterSchema> map = new EnumMap<>(NodeType.class);
    for (NodeDescriptor descriptor : CoreNodes.descriptors()) {
      map.put(descriptor.type(), descriptor.parameters());
    }
    return Collections.unmodifiableMap(map);
  }
}
