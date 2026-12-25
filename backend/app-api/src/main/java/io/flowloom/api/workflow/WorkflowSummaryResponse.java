package io.flowloom.api.workflow;

import java.time.Instant;
import java.util.UUID;

public record WorkflowSummaryResponse(
    UUID id, String name, Instant updatedAt, Integer publishedVersionNumber) {}
