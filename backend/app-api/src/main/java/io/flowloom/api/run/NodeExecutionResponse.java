package io.flowloom.api.run;

import java.time.Instant;
import java.util.Map;

public record NodeExecutionResponse(
    String nodeId,
    String name,
    String type,
    String status,
    int attempt,
    Map<String, Object> input,
    Map<String, Object> output,
    String outputPort,
    RunErrorDetail error,
    Instant startedAt,
    Instant finishedAt) {}
