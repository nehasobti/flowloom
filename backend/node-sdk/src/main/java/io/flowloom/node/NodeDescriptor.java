package io.flowloom.node;

import io.flowloom.engine.graph.NodeType;
import java.util.Objects;

public record NodeDescriptor(
    NodeType type,
    int version,
    String label,
    String defaultName,
    String description,
    NodeGroup group,
    String icon,
    ParameterSchema parameters) {

  public NodeDescriptor {
    Objects.requireNonNull(type, "type");
    if (version < 1) {
      throw new IllegalArgumentException("version must be >= 1");
    }
    Objects.requireNonNull(label, "label");
    Objects.requireNonNull(defaultName, "defaultName");
    Objects.requireNonNull(description, "description");
    Objects.requireNonNull(group, "group");
    Objects.requireNonNull(icon, "icon");
    Objects.requireNonNull(parameters, "parameters");
    if (label.isBlank() || defaultName.isBlank() || description.isBlank() || icon.isBlank()) {
      throw new IllegalArgumentException("Descriptor text fields must not be blank");
    }
  }
}
