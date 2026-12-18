package io.flowloom.node;

import io.flowloom.engine.graph.NodeType;

public interface NodeExecutor {

  NodeType type();

  NodeResult execute(NodeContext ctx);
}
