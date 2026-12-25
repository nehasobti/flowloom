package io.flowloom.security.workflow;

import io.flowloom.engine.graph.GraphError;
import io.flowloom.engine.graph.GraphErrorCode;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.expression.ExpressionError;
import io.flowloom.expression.FunctionRegistry;
import io.flowloom.expression.ParseResult;
import io.flowloom.expression.Template;
import io.flowloom.expression.TemplateParser;
import io.flowloom.expression.functions.StandardFunctions;
import io.flowloom.expression.types.TypeChecker;
import io.flowloom.expression.types.TypeDiagnostic;
import io.flowloom.expression.types.TypeEnvironment;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Validates {@code {{ ... }}} expression syntax and static types inside all string parameter values
 * of a workflow graph. Pure and stateless: never logs parameter values.
 */
public final class ExpressionParameterValidator {

  private static final FunctionRegistry FUNCTIONS = StandardFunctions.registry();

  private ExpressionParameterValidator() {}

  public static List<GraphError> validate(WorkflowGraph graph) {
    Objects.requireNonNull(graph, "graph must not be null");
    Map<NodeId, StepOutputTypes.NodeTypes> typesByNode = StepOutputTypes.forGraph(graph);
    List<GraphError> errors = new ArrayList<>();
    for (Node node : graph.nodes()) {
      StepOutputTypes.NodeTypes nodeTypes = typesByNode.get(node.id());
      TypeEnvironment env = nodeTypes != null ? nodeTypes.environment() : TypeEnvironment.empty();
      walkMap(node.id(), node.parameters(), "", env, errors);
    }
    return Collections.unmodifiableList(errors);
  }

  public static List<GraphError> validateNode(WorkflowGraph graph, Node node) {
    Objects.requireNonNull(graph, "graph must not be null");
    Objects.requireNonNull(node, "node must not be null");
    Map<NodeId, StepOutputTypes.NodeTypes> typesByNode = StepOutputTypes.forGraph(graph);
    StepOutputTypes.NodeTypes nodeTypes = typesByNode.get(node.id());
    TypeEnvironment env = nodeTypes != null ? nodeTypes.environment() : TypeEnvironment.empty();
    List<GraphError> errors = new ArrayList<>();
    walkMap(node.id(), node.parameters(), "", env, errors);
    return Collections.unmodifiableList(errors);
  }

  private static void walkMap(
      NodeId nodeId, Map<?, ?> map, String basePath, TypeEnvironment env, List<GraphError> errors) {
    for (Map.Entry<?, ?> entry : map.entrySet()) {
      String key = String.valueOf(entry.getKey());
      String childPath = basePath.isEmpty() ? key : basePath + "." + key;
      walkValue(nodeId, entry.getValue(), childPath, env, errors);
    }
  }

  private static void walkList(
      NodeId nodeId, List<?> list, String basePath, TypeEnvironment env, List<GraphError> errors) {
    for (int i = 0; i < list.size(); i++) {
      String childPath = basePath + "[" + i + "]";
      walkValue(nodeId, list.get(i), childPath, env, errors);
    }
  }

  private static void walkValue(
      NodeId nodeId, Object value, String fieldPath, TypeEnvironment env, List<GraphError> errors) {
    if (value instanceof String str) {
      validateString(nodeId, str, fieldPath, env, errors);
    } else if (value instanceof Map<?, ?> nestedMap) {
      walkMap(nodeId, nestedMap, fieldPath, env, errors);
    } else if (value instanceof List<?> nestedList) {
      walkList(nodeId, nestedList, fieldPath, env, errors);
    }
  }

  private static void validateString(
      NodeId nodeId, String text, String fieldPath, TypeEnvironment env, List<GraphError> errors) {
    if (!text.contains("{{")) {
      return;
    }
    ParseResult<Template> parsed = TemplateParser.parse(text);
    if (!parsed.isOk()) {
      ExpressionError first = parsed.errors().getFirst();
      String message =
          fieldPath + ": " + first.message() + " (at position " + first.span().start() + ")";
      errors.add(new GraphError(GraphErrorCode.EXPRESSION_INVALID, nodeId, message));
      return;
    }

    List<TypeDiagnostic> typeErrors = TypeChecker.check(parsed.value(), env, FUNCTIONS);
    if (!typeErrors.isEmpty()) {
      TypeDiagnostic first = typeErrors.getFirst();
      String message = fieldPath + ": " + first.message() + " (at position " + first.start() + ")";
      errors.add(new GraphError(GraphErrorCode.EXPRESSION_TYPE_ERROR, nodeId, message));
    }
  }
}
