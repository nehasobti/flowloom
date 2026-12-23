package io.flowloom.nodes.core;

import io.flowloom.engine.graph.NodeType;
import io.flowloom.node.NodeContext;
import io.flowloom.node.NodeDescriptor;
import io.flowloom.node.NodeExecutor;
import io.flowloom.node.NodeGroup;
import io.flowloom.node.NodeResult;
import io.flowloom.node.ParameterSchema;

public final class WebhookTriggerNode implements NodeExecutor {

  public static final NodeDescriptor DESCRIPTOR =
      new NodeDescriptor(
          NodeType.WEBHOOK_TRIGGER,
          1,
          "Webhook trigger",
          "Webhook",
          "Start when an external HTTP request arrives",
          NodeGroup.TRIGGERS,
          "webhookTrigger",
          ParameterSchema.empty());

  @Override
  public NodeType type() {
    return NodeType.WEBHOOK_TRIGGER;
  }

  @Override
  public NodeResult execute(NodeContext ctx) {
    return new NodeResult.Success("main", ctx.input());
  }
}
