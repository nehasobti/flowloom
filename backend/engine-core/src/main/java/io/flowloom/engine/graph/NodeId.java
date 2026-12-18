package io.flowloom.engine.graph;

import java.util.Objects;
import java.util.regex.Pattern;

public record NodeId(String value) implements Comparable<NodeId> {

  private static final int MAX_LENGTH = 64;
  private static final Pattern VALID_PATTERN = Pattern.compile("^[A-Za-z0-9_-]+$");

  public NodeId {
    Objects.requireNonNull(value, "value must not be null");
    if (value.isBlank() || value.length() > MAX_LENGTH || !VALID_PATTERN.matcher(value).matches()) {
      throw new IllegalArgumentException(
          "NodeId must be 1..64 characters matching [A-Za-z0-9_-]: " + value);
    }
  }

  @Override
  public int compareTo(NodeId other) {
    return this.value.compareTo(other.value);
  }
}
