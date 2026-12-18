package io.flowloom.api.workflow;

import java.util.List;

public record WorkflowListResponse(List<WorkflowSummaryResponse> workflows) {}
