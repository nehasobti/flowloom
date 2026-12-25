package io.flowloom.api.workflow;

import java.time.Instant;

public record WorkflowVersionSummaryResponse(
    int versionNumber,
    String message,
    Instant publishedAt,
    PublishedByResponse publishedBy,
    boolean isLive) {}
