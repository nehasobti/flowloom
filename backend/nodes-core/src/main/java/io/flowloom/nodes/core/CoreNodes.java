package io.flowloom.nodes.core;

import io.flowloom.engine.graph.NodeType;
import io.flowloom.node.NodeExecutor;
import java.util.EnumMap;
import java.util.Map;

public final class CoreNodes {

  private CoreNodes() {}

  public static Map<NodeType, NodeExecutor> executors() {
    Map<NodeType, NodeExecutor> map = new EnumMap<>(NodeType.class);
    register(map, new ManualTriggerNode());
    register(map, new WebhookTriggerNode());
    register(map, new SetNode());
    register(map, new IfNode());
    register(map, new HttpRequestNode());
    return Map.copyOf(map);
  }

  private static void register(Map<NodeType, NodeExecutor> map, NodeExecutor executor) {
    map.put(executor.type(), executor);
  }
}
