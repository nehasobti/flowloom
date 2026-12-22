package io.flowloom.api.node;

import io.flowloom.node.NodeDescriptor;
import java.util.List;

public record NodeTypeResponse(
    String type,
    int version,
    String label,
    String defaultName,
    String description,
    String group,
    String icon,
    boolean trigger,
    int inputs,
    List<String> outputs) {

  public static NodeTypeResponse from(NodeDescriptor descriptor) {
    return new NodeTypeResponse(
        descriptor.type().wireName(),
        descriptor.version(),
        descriptor.label(),
        descriptor.defaultName(),
        descriptor.description(),
        descriptor.group().wireName(),
        descriptor.icon(),
        descriptor.type().isTrigger(),
        descriptor.type().inputCount(),
        descriptor.type().outputs());
  }
}
