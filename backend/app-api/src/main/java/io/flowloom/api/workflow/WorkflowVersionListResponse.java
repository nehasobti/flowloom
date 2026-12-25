package io.flowloom.api.workflow;

import java.util.List;

public record WorkflowVersionListResponse(
    List<WorkflowVersionSummaryResponse> versions, Integer nextBefore) {}
