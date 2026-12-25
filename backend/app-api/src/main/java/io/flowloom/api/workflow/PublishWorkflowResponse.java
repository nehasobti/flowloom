package io.flowloom.api.workflow;

import java.time.Instant;

public record PublishWorkflowResponse(
    int versionNumber, String message, Instant publishedAt, PublishedByResponse publishedBy) {}
