package io.flowloom.engine.run;

public enum RunStatus {
  QUEUED("queued"),
  RUNNING("running"),
  SUCCEEDED("succeeded"),
  FAILED("failed");

  private final String databaseValue;

  RunStatus(String databaseValue) {
    this.databaseValue = databaseValue;
  }

  public String databaseValue() {
    return databaseValue;
  }

  public static RunStatus fromDatabase(String value) {
    if (value == null) {
      throw new IllegalArgumentException("RunStatus must not be null");
    }
    for (RunStatus status : values()) {
      if (status.databaseValue.equals(value)) {
        return status;
      }
    }
    throw new IllegalArgumentException("Unknown RunStatus: " + value);
  }
}
