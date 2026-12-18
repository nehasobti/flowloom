package io.flowloom.api.webhook;

import java.time.Instant;

public record WebhookSummaryResponse(String nodeId, Instant createdAt) {}
