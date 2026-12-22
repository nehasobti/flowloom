package io.flowloom.nodes.core;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.engine.graph.NodeType;
import io.flowloom.node.NodeDescriptor;
import io.flowloom.node.NodeGroup;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

class CoreNodesDescriptorTest {

  @Test
  void everyNodeTypeAndExecutorHasExactlyOneDescriptorInFixedOrder() {
    List<NodeDescriptor> descriptors = CoreNodes.descriptors();
    assertEquals(NodeType.values().length, descriptors.size());

    Set<NodeType> seen = EnumSet.noneOf(NodeType.class);
    for (NodeDescriptor descriptor : descriptors) {
      assertTrue(seen.add(descriptor.type()), "Duplicate descriptor for " + descriptor.type());
      assertEquals(1, descriptor.version());
    }
    assertEquals(EnumSet.allOf(NodeType.class), seen);
    assertEquals(CoreNodes.executors().keySet(), seen);

    assertEquals(
        List.of(
            NodeType.MANUAL_TRIGGER,
            NodeType.WEBHOOK_TRIGGER,
            NodeType.SET,
            NodeType.IF,
            NodeType.HTTP_REQUEST),
        descriptors.stream().map(NodeDescriptor::type).toList());

    assertEquals(NodeGroup.TRIGGERS, descriptors.get(0).group());
    assertEquals("Manual trigger", descriptors.get(0).label());
    assertEquals("Webhook", descriptors.get(1).defaultName());
    assertEquals(NodeGroup.ACTIONS, descriptors.get(2).group());
  }
}
