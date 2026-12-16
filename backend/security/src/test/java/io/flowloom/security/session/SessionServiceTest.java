package io.flowloom.security.session;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.security.identity.AccessToken;
import io.flowloom.security.identity.AccessTokenIssuer;
import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.NewUser;
import io.flowloom.security.identity.StoredCredentials;
import io.flowloom.security.identity.User;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.identity.UserRepository;
import io.flowloom.security.token.OpaqueToken;
import io.flowloom.security.token.TokenHash;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

class SessionServiceTest {

  private static final Duration REFRESH_TTL = Duration.ofDays(30);
  private static final Duration REUSE_GRACE = Duration.ofSeconds(10);

  private MutableClock clock;
  private InMemoryUserRepository userRepository;
  private InMemoryRefreshTokenRepository refreshTokenRepository;
  private AccessTokenIssuer tokenIssuer;
  private SessionService sessionService;
  private User alice;

  @BeforeEach
  void setUp() {
    clock = new MutableClock(Instant.parse("2026-12-15T10:00:00Z"));
    userRepository = new InMemoryUserRepository();
    refreshTokenRepository = new InMemoryRefreshTokenRepository();
    tokenIssuer =
        user ->
            new AccessToken(
                "access-" + user.id().value() + "-" + clock.instant().toEpochMilli(),
                clock.instant().plus(Duration.ofMinutes(15)));
    sessionService =
        new SessionService(
            userRepository,
            refreshTokenRepository,
            tokenIssuer,
            clock,
            REFRESH_TTL,
            Duration.ZERO,
            new SecureRandom());
    alice =
        userRepository.create(
            new NewUser(EmailAddress.parse("alice@example.com"), "$argon2id$hash", "Alice"));
  }

  @Test
  void startSessionStoresOnlyHashAndNeverRawToken() {
    TokenPair pair = sessionService.startSession(alice);

    assertEquals(1, refreshTokenRepository.storedCount());
    assertTrue(refreshTokenRepository.containsHash(TokenHash.sha256(pair.refreshToken())));
    assertEquals(clock.instant().plus(REFRESH_TTL), pair.refreshTokenExpiresAt());
  }

  @Test
  void refreshRotatesTokenAndInvalidatesOldToken() {
    TokenPair first = sessionService.startSession(alice);
    clock.advance(Duration.ofMinutes(5));

    TokenPair second = sessionService.refresh(first.refreshToken().value());

    assertNotEquals(first.refreshToken().value(), second.refreshToken().value());
    assertNotEquals(first.accessToken().value(), second.accessToken().value());
    assertThrows(
        InvalidRefreshTokenException.class,
        () -> sessionService.refresh(first.refreshToken().value()));
  }

  @Test
  void reusingUsedTokenRevokesEntireFamilyIncludingNewestToken() {
    TokenPair first = sessionService.startSession(alice);
    TokenPair second = sessionService.refresh(first.refreshToken().value());

    // Replay the already-used first token -> triggers family revocation
    assertThrows(
        InvalidRefreshTokenException.class,
        () -> sessionService.refresh(first.refreshToken().value()));

    // The newest token in the same family must now also fail
    assertThrows(
        InvalidRefreshTokenException.class,
        () -> sessionService.refresh(second.refreshToken().value()));
  }

  @Test
  void expiredTokenFails() {
    TokenPair pair = sessionService.startSession(alice);
    clock.advance(REFRESH_TTL.plusSeconds(1));

    assertThrows(
        InvalidRefreshTokenException.class,
        () -> sessionService.refresh(pair.refreshToken().value()));
  }

  @ParameterizedTest
  @MethodSource("malformedTokens")
  void malformedTokensFailWithInvalidRefreshTokenException(String malformed) {
    assertThrows(InvalidRefreshTokenException.class, () -> sessionService.refresh(malformed));
  }

  private static Stream<String> malformedTokens() {
    return Stream.of(
        null, "", "a".repeat(42), "a".repeat(44), "a".repeat(42) + "+", "a".repeat(42) + "=");
  }

  @Test
  void logoutRevokesFamilyAndIgnoresUnknownOrMalformedTokens() {
    TokenPair pair = sessionService.startSession(alice);
    sessionService.logout(pair.refreshToken().value());

    assertThrows(
        InvalidRefreshTokenException.class,
        () -> sessionService.refresh(pair.refreshToken().value()));

    assertDoesNotThrow(
        () -> sessionService.logout(OpaqueToken.generate(new SecureRandom()).value()));
    assertDoesNotThrow(() -> sessionService.logout("not-a-valid-token"));
    assertDoesNotThrow(() -> sessionService.logout(null));
  }

  @Test
  void refreshForDeletedUserFails() {
    TokenPair pair = sessionService.startSession(alice);
    userRepository.delete(alice.id());

    assertThrows(
        InvalidRefreshTokenException.class,
        () -> sessionService.refresh(pair.refreshToken().value()));
  }

  @Test
  void reuseWithinGraceWindowReturnsWorkingPairWithoutRevokingFamily() {
    SessionService withGrace =
        new SessionService(
            userRepository,
            refreshTokenRepository,
            tokenIssuer,
            clock,
            REFRESH_TTL,
            REUSE_GRACE,
            new SecureRandom());

    TokenPair first = withGrace.startSession(alice);
    TokenPair second = withGrace.refresh(first.refreshToken().value());

    clock.advance(Duration.ofSeconds(5));
    TokenPair third = withGrace.refresh(first.refreshToken().value());

    assertNotEquals(second.refreshToken().value(), third.refreshToken().value());
    // Family was not revoked: both issued tokens still work
    clock.advance(Duration.ofSeconds(1));
    assertDoesNotThrow(() -> withGrace.refresh(second.refreshToken().value()));
    assertDoesNotThrow(() -> withGrace.refresh(third.refreshToken().value()));
  }

  @Test
  void reuseAfterGraceWindowRevokesFamilyAndFails() {
    SessionService withGrace =
        new SessionService(
            userRepository,
            refreshTokenRepository,
            tokenIssuer,
            clock,
            REFRESH_TTL,
            REUSE_GRACE,
            new SecureRandom());

    TokenPair first = withGrace.startSession(alice);
    TokenPair second = withGrace.refresh(first.refreshToken().value());

    clock.advance(Duration.ofSeconds(11));
    assertThrows(
        InvalidRefreshTokenException.class, () -> withGrace.refresh(first.refreshToken().value()));

    assertThrows(
        InvalidRefreshTokenException.class, () -> withGrace.refresh(second.refreshToken().value()));
  }

  @Test
  void toStringOfRefreshTokenValueAndTokenPairHidesSecrets() {
    TokenPair pair = sessionService.startSession(alice);

    assertFalse(pair.refreshToken().toString().contains(pair.refreshToken().value()));
    assertFalse(pair.toString().contains(pair.refreshToken().value()));
    assertFalse(pair.toString().contains(pair.accessToken().value()));
  }

  private static final class MutableClock extends Clock {

    private Instant current;

    MutableClock(Instant initial) {
      this.current = initial;
    }

    void advance(Duration duration) {
      this.current = this.current.plus(duration);
    }

    @Override
    public ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(ZoneId zone) {
      return this;
    }

    @Override
    public Instant instant() {
      return current;
    }
  }

  private static final class InMemoryRefreshTokenRepository implements RefreshTokenRepository {

    private final Map<TokenHash, StoredToken> byHash = new LinkedHashMap<>();

    @Override
    public void store(NewRefreshToken token) {
      byHash.put(
          token.tokenHash(),
          new StoredToken(token.userId(), token.familyId(), token.expiresAt(), null, null));
    }

    @Override
    public RotationResult consumeForRotation(TokenHash hash, Instant now, Duration reuseGrace) {
      StoredToken stored = byHash.get(hash);
      if (stored == null) {
        return new RotationResult.Invalid();
      }
      if (stored.revokedAt != null) {
        return new RotationResult.Invalid();
      }
      if (stored.usedAt != null) {
        if (!reuseGrace.isZero()
            && stored.expiresAt.isAfter(now)
            && !stored.usedAt.isBefore(now.minus(reuseGrace))) {
          return new RotationResult.ReusedWithinGrace(stored.userId, stored.familyId);
        }
        return new RotationResult.AlreadyUsed(stored.familyId);
      }
      if (!stored.expiresAt.isAfter(now)) {
        return new RotationResult.Invalid();
      }
      stored.usedAt = now;
      return new RotationResult.Consumed(stored.userId, stored.familyId);
    }

    @Override
    public void revokeFamily(UUID familyId, Instant now) {
      for (StoredToken token : byHash.values()) {
        if (token.familyId.equals(familyId) && token.revokedAt == null) {
          token.revokedAt = now;
        }
      }
    }

    @Override
    public Optional<UUID> findFamilyByHash(TokenHash hash) {
      StoredToken stored = byHash.get(hash);
      return stored == null ? Optional.empty() : Optional.of(stored.familyId);
    }

    int storedCount() {
      return byHash.size();
    }

    boolean containsHash(TokenHash hash) {
      return byHash.containsKey(hash);
    }

    private static final class StoredToken {
      final UserId userId;
      final UUID familyId;
      final Instant expiresAt;
      Instant usedAt;
      Instant revokedAt;

      StoredToken(
          UserId userId, UUID familyId, Instant expiresAt, Instant usedAt, Instant revokedAt) {
        this.userId = userId;
        this.familyId = familyId;
        this.expiresAt = expiresAt;
        this.usedAt = usedAt;
        this.revokedAt = revokedAt;
      }
    }
  }

  private static final class InMemoryUserRepository implements UserRepository {

    private final Map<UserId, User> byId = new LinkedHashMap<>();

    @Override
    public User create(NewUser newUser) {
      User user =
          new User(
              new UserId(UUID.randomUUID()), newUser.email(), newUser.displayName(), Instant.now());
      byId.put(user.id(), user);
      return user;
    }

    @Override
    public Optional<User> findById(UserId id) {
      return Optional.ofNullable(byId.get(id));
    }

    @Override
    public Optional<User> findByEmail(EmailAddress email) {
      return byId.values().stream().filter(u -> u.email().equals(email)).findFirst();
    }

    @Override
    public Optional<StoredCredentials> findCredentialsByEmail(EmailAddress email) {
      return Optional.empty();
    }

    void delete(UserId id) {
      byId.remove(id);
    }
  }
}
