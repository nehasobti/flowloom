package io.flowloom.nodes.core;

import io.flowloom.engine.graph.NodeType;
import io.flowloom.node.NodeContext;
import io.flowloom.node.NodeDescriptor;
import io.flowloom.node.NodeExecutor;
import io.flowloom.node.NodeGroup;
import io.flowloom.node.NodeResult;
import io.flowloom.node.ParameterField;
import io.flowloom.node.ParameterSchema;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class SetNode implements NodeExecutor {

  public static final ParameterSchema PARAMETERS =
      new ParameterSchema(
          null,
          List.of(
              new ParameterField.TypedMapField(
                  "values",
                  "Values",
                  true,
                  null,
                  true,
                  "value",
                  "+ Add value",
                  "Add at least one value",
                  "Every value needs a key",
                  "Keys must be unique",
                  "Enter a key",
                  "Duplicate key",
                  "Enter a number"),
              new ParameterField.BooleanField(
                  "keepInput",
                  "Keep the incoming data",
                  false,
                  null,
                  true,
                  "Must be true or false")));

  public static final NodeDescriptor DESCRIPTOR =
      new NodeDescriptor(
          NodeType.SET,
          1,
          "Set",
          "Set",
          "Set or add fields on the current item",
          NodeGroup.ACTIONS,
          "set",
          PARAMETERS);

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
    if (params.containsKey("keepInput") && params.get("keepInput") != null) {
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
