package io.flowloom.api.run;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public record RunDetailResponse(
    UUID id,
    UUID workflowId,
    String status,
    String triggerType,
    Integer versionNumber,
    Map<String, Object> payload,
    Instant createdAt,
    Instant startedAt,
    Instant finishedAt,
    RunErrorDetail error,
    List<NodeExecutionResponse> nodes) {}
