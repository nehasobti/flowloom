package io.flowloom.api.workflow;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import tools.jackson.databind.node.ObjectNode;

public record WorkflowResponse(
    UUID id,
    UUID workspaceId,
    String name,
    long revision,
    ObjectNode graph,
    List<GraphErrorResponse> errors,
    Instant createdAt,
    Instant updatedAt,
    PublishedWorkflowInfoResponse published) {}
