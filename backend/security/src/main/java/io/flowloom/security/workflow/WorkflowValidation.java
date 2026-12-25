package io.flowloom.security.workflow;

import io.flowloom.engine.graph.GraphError;
import io.flowloom.engine.graph.GraphValidator;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.WorkflowGraph;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Objects;

/**
 * Runs structural graph validation, then schema-based parameter validation, then expression
 * validation on every step.
 */
public final class WorkflowValidation {

  private WorkflowValidation() {}

  public static List<GraphError> validate(GraphValidator graphValidator, WorkflowGraph graph) {
    Objects.requireNonNull(graphValidator, "graphValidator must not be null");
    Objects.requireNonNull(graph, "graph must not be null");

    List<GraphError> graphErrors = graphValidator.validate(graph);
    List<GraphError> paramErrors = NodeParameterValidator.validate(graph);
    List<GraphError> exprErrors = ExpressionParameterValidator.validate(graph);
    if (paramErrors.isEmpty() && exprErrors.isEmpty()) {
      return graphErrors;
    }
    if (graphErrors.isEmpty() && exprErrors.isEmpty()) {
      return paramErrors;
    }
    if (graphErrors.isEmpty() && paramErrors.isEmpty()) {
      return exprErrors;
    }
    List<GraphError> combined =
        new ArrayList<>(graphErrors.size() + paramErrors.size() + exprErrors.size());
    combined.addAll(graphErrors);
    combined.addAll(paramErrors);
    combined.addAll(exprErrors);
    return Collections.unmodifiableList(combined);
  }

  /**
   * Validates only a single step's parameter schema and expressions, ignoring structural graph
   * errors and problems on other steps.
   */
  public static List<GraphError> validateStep(WorkflowGraph graph, Node node) {
    Objects.requireNonNull(graph, "graph must not be null");
    Objects.requireNonNull(node, "node must not be null");

    List<GraphError> paramErrors = NodeParameterValidator.validateNode(node);
    List<GraphError> exprErrors = ExpressionParameterValidator.validateNode(graph, node);
    if (exprErrors.isEmpty()) {
      return paramErrors;
    }
    if (paramErrors.isEmpty()) {
      return exprErrors;
    }
    List<GraphError> combined = new ArrayList<>(paramErrors.size() + exprErrors.size());
    combined.addAll(paramErrors);
    combined.addAll(exprErrors);
    return Collections.unmodifiableList(combined);
  }
}
