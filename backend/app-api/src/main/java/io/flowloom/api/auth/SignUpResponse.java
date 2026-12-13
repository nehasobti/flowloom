package io.flowloom.api.auth;

import java.time.Instant;
import java.util.UUID;

public record SignUpResponse(UUID id, String email, String displayName, Instant createdAt) {}
