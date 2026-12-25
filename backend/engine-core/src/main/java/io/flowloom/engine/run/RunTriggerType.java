package io.flowloom.engine.run;

import java.util.Objects;

public enum RunTriggerType {
  MANUAL("manual"),
  WEBHOOK("webhook"),
  STEP_TEST("step_test");

  private final String databaseValue;

  RunTriggerType(String databaseValue) {
    this.databaseValue = databaseValue;
  }

  public String databaseValue() {
    return databaseValue;
  }

  public static RunTriggerType fromDatabaseValue(String value) {
    Objects.requireNonNull(value, "value must not be null");
    for (RunTriggerType type : values()) {
      if (type.databaseValue.equals(value)) {
        return type;
      }
    }
    throw new IllegalArgumentException("Unknown run trigger type: " + value);
  }
}
