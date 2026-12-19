package io.flowloom.security.workflow;

import io.flowloom.engine.graph.GraphError;
import io.flowloom.engine.graph.GraphValidator;
import io.flowloom.engine.graph.WorkflowGraph;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Objects;

/** Runs structural graph validation followed by expression syntax validation on every step. */
public final class WorkflowValidation {

  private WorkflowValidation() {}

  public static List<GraphError> validate(GraphValidator graphValidator, WorkflowGraph graph) {
    Objects.requireNonNull(graphValidator, "graphValidator must not be null");
    Objects.requireNonNull(graph, "graph must not be null");

    List<GraphError> graphErrors = graphValidator.validate(graph);
    List<GraphError> exprErrors = ExpressionParameterValidator.validate(graph);
    if (exprErrors.isEmpty()) {
      return graphErrors;
    }
    if (graphErrors.isEmpty()) {
      return exprErrors;
    }
    List<GraphError> combined = new ArrayList<>(graphErrors.size() + exprErrors.size());
    combined.addAll(graphErrors);
    combined.addAll(exprErrors);
    return Collections.unmodifiableList(combined);
  }
}
