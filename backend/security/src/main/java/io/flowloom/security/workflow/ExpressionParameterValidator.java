package io.flowloom.security.workflow;

import io.flowloom.engine.graph.GraphError;
import io.flowloom.engine.graph.GraphErrorCode;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.WorkflowGraph;
import io.flowloom.expression.ExpressionError;
import io.flowloom.expression.ParseResult;
import io.flowloom.expression.Template;
import io.flowloom.expression.TemplateParser;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Validates {@code {{ ... }}} expression syntax inside all string parameter values of a workflow
 * graph. Pure and stateless: inspects syntax only without evaluating or logging parameter values.
 */
public final class ExpressionParameterValidator {

  private ExpressionParameterValidator() {}

  public static List<GraphError> validate(WorkflowGraph graph) {
    Objects.requireNonNull(graph, "graph must not be null");
    List<GraphError> errors = new ArrayList<>();
    for (Node node : graph.nodes()) {
      walkMap(node.id(), node.parameters(), "", errors);
    }
    return Collections.unmodifiableList(errors);
  }

  private static void walkMap(
      NodeId nodeId, Map<?, ?> map, String basePath, List<GraphError> errors) {
    for (Map.Entry<?, ?> entry : map.entrySet()) {
      String key = String.valueOf(entry.getKey());
      String childPath = basePath.isEmpty() ? key : basePath + "." + key;
      walkValue(nodeId, entry.getValue(), childPath, errors);
    }
  }

  private static void walkList(
      NodeId nodeId, List<?> list, String basePath, List<GraphError> errors) {
    for (int i = 0; i < list.size(); i++) {
      String childPath = basePath + "[" + i + "]";
      walkValue(nodeId, list.get(i), childPath, errors);
    }
  }

  private static void walkValue(
      NodeId nodeId, Object value, String fieldPath, List<GraphError> errors) {
    if (value instanceof String str) {
      validateString(nodeId, str, fieldPath, errors);
    } else if (value instanceof Map<?, ?> nestedMap) {
      walkMap(nodeId, nestedMap, fieldPath, errors);
    } else if (value instanceof List<?> nestedList) {
      walkList(nodeId, nestedList, fieldPath, errors);
    }
  }

  private static void validateString(
      NodeId nodeId, String text, String fieldPath, List<GraphError> errors) {
    if (!text.contains("{{")) {
      return;
    }
    ParseResult<Template> parsed = TemplateParser.parse(text);
    if (!parsed.isOk()) {
      ExpressionError first = parsed.errors().getFirst();
      String message =
          fieldPath + ": " + first.message() + " (at position " + first.span().start() + ")";
      errors.add(new GraphError(GraphErrorCode.EXPRESSION_INVALID, nodeId, message));
    }
  }
}
