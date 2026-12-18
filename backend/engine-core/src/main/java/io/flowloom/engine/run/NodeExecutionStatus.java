package io.flowloom.engine.run;

public enum NodeExecutionStatus {
  QUEUED("queued"),
  RUNNING("running"),
  SUCCEEDED("succeeded"),
  FAILED("failed");

  private final String databaseValue;

  NodeExecutionStatus(String databaseValue) {
    this.databaseValue = databaseValue;
  }

  public String databaseValue() {
    return databaseValue;
  }

  public static NodeExecutionStatus fromDatabase(String value) {
    if (value == null) {
      throw new IllegalArgumentException("NodeExecutionStatus must not be null");
    }
    for (NodeExecutionStatus status : values()) {
      if (status.databaseValue.equals(value)) {
        return status;
      }
    }
    throw new IllegalArgumentException("Unknown NodeExecutionStatus: " + value);
  }
}
