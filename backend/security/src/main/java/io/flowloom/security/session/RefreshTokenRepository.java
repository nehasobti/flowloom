package io.flowloom.security.session;

import io.flowloom.security.token.TokenHash;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

public interface RefreshTokenRepository {

  void store(NewRefreshToken newRefreshToken);

  RotationResult consumeForRotation(TokenHash hash, Instant now, Duration reuseGrace);

  void revokeFamily(UUID familyId, Instant now);

  Optional<UUID> findFamilyByHash(TokenHash hash);
}
