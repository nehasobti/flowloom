package io.flowloom.nodes.core;

import io.flowloom.engine.graph.NodeType;
import io.flowloom.node.NodeContext;
import io.flowloom.node.NodeDescriptor;
import io.flowloom.node.NodeExecutor;
import io.flowloom.node.NodeGroup;
import io.flowloom.node.NodeResult;
import java.util.LinkedHashMap;
import java.util.Map;

public final class SetNode implements NodeExecutor {

  public static final NodeDescriptor DESCRIPTOR =
      new NodeDescriptor(
          NodeType.SET,
          1,
          "Set",
          "Set",
          "Set or add fields on the current item",
          NodeGroup.ACTIONS,
          "set",
          null);

  private static final String INVALID_PARAMETERS = "invalid_parameters";

  @Override
  public NodeType type() {
    return NodeType.SET;
  }

  @Override
  public NodeResult execute(NodeContext ctx) {
    Map<String, Object> params = ctx.node().parameters();

    Object rawValues = params.get("values");
    if (!(rawValues instanceof Map<?, ?> valuesMap)) {
      return new NodeResult.Failure(
          INVALID_PARAMETERS, "Parameter 'values' is required and must be an object", false);
    }

    boolean keepInput = true;
    if (params.containsKey("keepInput")) {
      Object rawKeep = params.get("keepInput");
      if (!(rawKeep instanceof Boolean b)) {
        return new NodeResult.Failure(
            INVALID_PARAMETERS, "Parameter 'keepInput' must be a boolean", false);
      }
      keepInput = b;
    }

    Map<String, Object> output = new LinkedHashMap<>();
    if (keepInput) {
      output.putAll(ctx.input());
    }
    for (Map.Entry<?, ?> entry : valuesMap.entrySet()) {
      output.put(String.valueOf(entry.getKey()), entry.getValue());
    }

    return new NodeResult.Success("main", output);
  }
}
