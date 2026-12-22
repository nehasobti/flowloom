package io.flowloom.node;

public enum NodeGroup {
  TRIGGERS("triggers"),
  ACTIONS("actions");

  private final String wireName;

  NodeGroup(String wireName) {
    this.wireName = wireName;
  }

  public String wireName() {
    return wireName;
  }
}
