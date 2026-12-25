package io.flowloom.api.workflow;

import java.time.Instant;
import tools.jackson.databind.JsonNode;

public record WorkflowVersionDetailResponse(
    int versionNumber,
    String message,
    Instant publishedAt,
    PublishedByResponse publishedBy,
    boolean isLive,
    JsonNode graph) {}
