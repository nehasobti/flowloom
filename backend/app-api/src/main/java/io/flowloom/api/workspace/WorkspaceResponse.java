package io.flowloom.api.workspace;

import java.time.Instant;
import java.util.UUID;

public record WorkspaceResponse(
    UUID id, String name, String slug, String role, Instant createdAt) {}
