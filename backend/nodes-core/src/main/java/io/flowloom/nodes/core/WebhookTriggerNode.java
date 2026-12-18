package io.flowloom.nodes.core;

import io.flowloom.engine.graph.NodeType;
import io.flowloom.node.NodeContext;
import io.flowloom.node.NodeExecutor;
import io.flowloom.node.NodeResult;

public final class WebhookTriggerNode implements NodeExecutor {

  @Override
  public NodeType type() {
    return NodeType.WEBHOOK_TRIGGER;
  }

  @Override
  public NodeResult execute(NodeContext ctx) {
    return new NodeResult.Success("main", ctx.input());
  }
}
