package io.flowloom.nodes.core;

import io.flowloom.engine.graph.NodeType;
import io.flowloom.node.NodeContext;
import io.flowloom.node.NodeDescriptor;
import io.flowloom.node.NodeExecutor;
import io.flowloom.node.NodeGroup;
import io.flowloom.node.NodeResult;
import io.flowloom.node.ParameterSchema;

public final class ManualTriggerNode implements NodeExecutor {

  public static final NodeDescriptor DESCRIPTOR =
      new NodeDescriptor(
          NodeType.MANUAL_TRIGGER,
          1,
          "Manual trigger",
          "Manual trigger",
          "Run this workflow on demand with test data",
          NodeGroup.TRIGGERS,
          "manualTrigger",
          ParameterSchema.empty("Runs when you press Run. No settings needed."));

  @Override
  public NodeType type() {
    return NodeType.MANUAL_TRIGGER;
  }

  @Override
  public NodeResult execute(NodeContext ctx) {
    return new NodeResult.Success("main", ctx.input());
  }
}
