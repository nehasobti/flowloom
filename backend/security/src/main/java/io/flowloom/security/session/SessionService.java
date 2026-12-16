package io.flowloom.security.session;

import io.flowloom.security.identity.AccessToken;
import io.flowloom.security.identity.AccessTokenIssuer;
import io.flowloom.security.identity.User;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.identity.UserRepository;
import io.flowloom.security.token.OpaqueToken;
import io.flowloom.security.token.TokenHash;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

public final class SessionService {

  private final UserRepository userRepository;
  private final RefreshTokenRepository refreshTokenRepository;
  private final AccessTokenIssuer accessTokenIssuer;
  private final Clock clock;
  private final Duration refreshTokenTtl;
  private final Duration reuseGrace;
  private final SecureRandom secureRandom;

  public SessionService(
      UserRepository userRepository,
      RefreshTokenRepository refreshTokenRepository,
      AccessTokenIssuer accessTokenIssuer,
      Clock clock,
      Duration refreshTokenTtl,
      Duration reuseGrace,
      SecureRandom secureRandom) {
    this.userRepository = Objects.requireNonNull(userRepository, "userRepository must not be null");
    this.refreshTokenRepository =
        Objects.requireNonNull(refreshTokenRepository, "refreshTokenRepository must not be null");
    this.accessTokenIssuer =
        Objects.requireNonNull(accessTokenIssuer, "accessTokenIssuer must not be null");
    this.clock = Objects.requireNonNull(clock, "clock must not be null");
    this.refreshTokenTtl =
        Objects.requireNonNull(refreshTokenTtl, "refreshTokenTtl must not be null");
    if (refreshTokenTtl.isZero() || refreshTokenTtl.isNegative()) {
      throw new IllegalArgumentException("refreshTokenTtl must be positive");
    }
    this.reuseGrace = Objects.requireNonNull(reuseGrace, "reuseGrace must not be null");
    if (reuseGrace.isNegative() || reuseGrace.compareTo(refreshTokenTtl) >= 0) {
      throw new IllegalArgumentException(
          "reuseGrace must be zero or positive and shorter than refreshTokenTtl");
    }
    this.secureRandom = Objects.requireNonNull(secureRandom, "secureRandom must not be null");
  }

  public TokenPair startSession(User user) {
    Objects.requireNonNull(user, "user must not be null");
    return issuePair(user, UUID.randomUUID(), clock.instant());
  }

  public TokenPair refresh(String rawToken) {
    OpaqueToken tokenValue;
    try {
      tokenValue = OpaqueToken.parse(rawToken);
    } catch (IllegalArgumentException ex) {
      throw new InvalidRefreshTokenException();
    }

    Instant now = clock.instant();
    RotationResult result =
        refreshTokenRepository.consumeForRotation(TokenHash.sha256(tokenValue), now, reuseGrace);

    return switch (result) {
      case RotationResult.Consumed consumed ->
          issuePairForUserId(consumed.userId(), consumed.familyId(), now);
      case RotationResult.ReusedWithinGrace reused ->
          issuePairForUserId(reused.userId(), reused.familyId(), now);
      case RotationResult.AlreadyUsed alreadyUsed -> {
        refreshTokenRepository.revokeFamily(alreadyUsed.familyId(), now);
        throw new InvalidRefreshTokenException();
      }
      case RotationResult.Invalid invalid -> throw new InvalidRefreshTokenException();
    };
  }

  public void logout(String rawToken) {
    OpaqueToken tokenValue;
    try {
      tokenValue = OpaqueToken.parse(rawToken);
    } catch (IllegalArgumentException ex) {
      return;
    }

    refreshTokenRepository
        .findFamilyByHash(TokenHash.sha256(tokenValue))
        .ifPresent(familyId -> refreshTokenRepository.revokeFamily(familyId, clock.instant()));
  }

  private TokenPair issuePairForUserId(UserId userId, UUID familyId, Instant now) {
    User user = userRepository.findById(userId).orElseThrow(InvalidRefreshTokenException::new);
    return issuePair(user, familyId, now);
  }

  private TokenPair issuePair(User user, UUID familyId, Instant now) {
    OpaqueToken refreshToken = OpaqueToken.generate(secureRandom);
    Instant refreshExpiresAt = now.plus(refreshTokenTtl);
    refreshTokenRepository.store(
        new NewRefreshToken(user.id(), familyId, TokenHash.sha256(refreshToken), refreshExpiresAt));
    AccessToken accessToken = accessTokenIssuer.issue(user);
    return new TokenPair(accessToken, refreshToken, refreshExpiresAt);
  }
}
