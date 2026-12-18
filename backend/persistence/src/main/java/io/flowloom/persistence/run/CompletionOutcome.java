package io.flowloom.persistence.run;

public enum CompletionOutcome {
  COMPLETED,
  RETRIED,
  FAILED,
  LOST_LEASE
}
