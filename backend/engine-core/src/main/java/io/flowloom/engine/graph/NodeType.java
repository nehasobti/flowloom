package io.flowloom.engine.graph;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;

public enum NodeType {
  MANUAL_TRIGGER("manualTrigger", true, 0, List.of("main")),
  WEBHOOK_TRIGGER("webhookTrigger", true, 0, List.of("main")),
  IF("if", false, 1, List.of("true", "false")),
  SET("set", false, 1, List.of("main")),
  HTTP_REQUEST("httpRequest", false, 1, List.of("main"));

  private static final Map<String, NodeType> BY_WIRE_NAME =
      Arrays.stream(values())
          .collect(Collectors.toUnmodifiableMap(NodeType::wireName, Function.identity()));

  private final String wireName;
  private final boolean trigger;
  private final int inputCount;
  private final List<String> outputs;

  NodeType(String wireName, boolean trigger, int inputCount, List<String> outputs) {
    this.wireName = wireName;
    this.trigger = trigger;
    this.inputCount = inputCount;
    this.outputs = List.copyOf(outputs);
  }

  public String wireName() {
    return wireName;
  }

  public boolean isTrigger() {
    return trigger;
  }

  public int inputCount() {
    return inputCount;
  }

  public List<String> outputs() {
    return outputs;
  }

  public static Optional<NodeType> fromWireName(String wireName) {
    if (wireName == null) {
      return Optional.empty();
    }
    return Optional.ofNullable(BY_WIRE_NAME.get(wireName));
  }
}
