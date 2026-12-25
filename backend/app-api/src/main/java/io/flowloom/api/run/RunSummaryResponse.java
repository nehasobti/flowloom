package io.flowloom.api.run;

import java.time.Instant;
import java.util.UUID;

public record RunSummaryResponse(
    UUID id,
    String status,
    Instant createdAt,
    Instant startedAt,
    Instant finishedAt,
    Integer versionNumber) {}
