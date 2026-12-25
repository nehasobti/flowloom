package io.flowloom.api.workflow;

import java.time.Instant;
import java.util.List;

public record PublishedWorkflowInfoResponse(
    int versionNumber,
    Instant publishedAt,
    PublishedByResponse publishedBy,
    boolean hasUnpublishedChanges,
    List<String> webhookNodeIds) {}
