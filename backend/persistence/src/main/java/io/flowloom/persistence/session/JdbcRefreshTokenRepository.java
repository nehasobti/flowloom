package io.flowloom.persistence.session;

import io.flowloom.security.identity.UserId;
import io.flowloom.security.session.NewRefreshToken;
import io.flowloom.security.session.RefreshTokenRepository;
import io.flowloom.security.session.RotationResult;
import io.flowloom.security.session.TokenHash;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;

public final class JdbcRefreshTokenRepository implements RefreshTokenRepository {

  private static final String INSERT_SQL =
      """
      INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
      VALUES (:userId, :familyId, :tokenHash, :expiresAt)
      """;

  private static final String CONSUME_SQL =
      """
      UPDATE refresh_tokens
      SET used_at = :now
      WHERE token_hash = :hash
        AND used_at IS NULL
        AND revoked_at IS NULL
        AND expires_at > :now
      RETURNING user_id, family_id
      """;

  private static final String INSPECT_BY_HASH_SQL =
      """
      SELECT user_id, family_id, used_at, revoked_at, expires_at
      FROM refresh_tokens
      WHERE token_hash = :hash
      """;

  private static final String REVOKE_FAMILY_SQL =
      """
      UPDATE refresh_tokens
      SET revoked_at = :now
      WHERE family_id = :familyId
        AND revoked_at IS NULL
      """;

  private static final String FIND_FAMILY_BY_HASH_SQL =
      """
      SELECT family_id
      FROM refresh_tokens
      WHERE token_hash = :hash
      """;

  private final JdbcClient jdbcClient;

  public JdbcRefreshTokenRepository(JdbcClient jdbcClient) {
    this.jdbcClient = Objects.requireNonNull(jdbcClient, "jdbcClient must not be null");
  }

  @Override
  public void store(NewRefreshToken newRefreshToken) {
    Objects.requireNonNull(newRefreshToken, "newRefreshToken must not be null");
    jdbcClient
        .sql(INSERT_SQL)
        .param("userId", newRefreshToken.userId().value())
        .param("familyId", newRefreshToken.familyId())
        .param("tokenHash", newRefreshToken.tokenHash().bytes())
        .param("expiresAt", OffsetDateTime.ofInstant(newRefreshToken.expiresAt(), ZoneOffset.UTC))
        .update();
  }

  @Override
  public RotationResult consumeForRotation(TokenHash hash, Instant now, Duration reuseGrace) {
    Objects.requireNonNull(hash, "hash must not be null");
    Objects.requireNonNull(now, "now must not be null");
    Objects.requireNonNull(reuseGrace, "reuseGrace must not be null");

    byte[] hashBytes = hash.bytes();
    OffsetDateTime nowUtc = OffsetDateTime.ofInstant(now, ZoneOffset.UTC);

    Optional<RotationResult.Consumed> consumed =
        jdbcClient
            .sql(CONSUME_SQL)
            .param("now", nowUtc)
            .param("hash", hashBytes)
            .query((rs, rowNum) ->
                new RotationResult.Consumed(
                    new UserId(rs.getObject("user_id", UUID.class)),
                    rs.getObject("family_id", UUID.class)))
            .optional();

    if (consumed.isPresent()) {
      return consumed.get();
    }

    return jdbcClient
        .sql(INSPECT_BY_HASH_SQL)
        .param("hash", hashBytes)
        .query((rs, rowNum) -> {
          UUID userId = rs.getObject("user_id", UUID.class);
          UUID familyId = rs.getObject("family_id", UUID.class);
          OffsetDateTime usedAt = rs.getObject("used_at", OffsetDateTime.class);
          OffsetDateTime revokedAt = rs.getObject("revoked_at", OffsetDateTime.class);
          OffsetDateTime expiresAt = rs.getObject("expires_at", OffsetDateTime.class);
          if (usedAt != null && revokedAt == null) {
            if (!reuseGrace.isZero()
                && expiresAt.toInstant().isAfter(now)
                && !usedAt.toInstant().isBefore(now.minus(reuseGrace))) {
              return (RotationResult)
                  new RotationResult.ReusedWithinGrace(new UserId(userId), familyId);
            }
            return (RotationResult) new RotationResult.AlreadyUsed(familyId);
          }
          return (RotationResult) new RotationResult.Invalid();
        })
        .optional()
        .orElseGet(RotationResult.Invalid::new);
  }

  @Override
  public void revokeFamily(UUID familyId, Instant now) {
    Objects.requireNonNull(familyId, "familyId must not be null");
    Objects.requireNonNull(now, "now must not be null");
    jdbcClient
        .sql(REVOKE_FAMILY_SQL)
        .param("now", OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
        .param("familyId", familyId)
        .update();
  }

  @Override
  public Optional<UUID> findFamilyByHash(TokenHash hash) {
    Objects.requireNonNull(hash, "hash must not be null");
    return jdbcClient
        .sql(FIND_FAMILY_BY_HASH_SQL)
        .param("hash", hash.bytes())
        .query((rs, rowNum) -> rs.getObject("family_id", UUID.class))
        .optional();
  }
}
