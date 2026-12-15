package io.flowloom.api.security;

import io.flowloom.api.config.JwtProperties;
import io.flowloom.security.identity.AccessToken;
import io.flowloom.security.identity.AccessTokenIssuer;
import io.flowloom.security.identity.User;
import java.time.Clock;
import java.time.Instant;
import java.util.Objects;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;

public final class JwtAccessTokenIssuer implements AccessTokenIssuer {

  private final JwtEncoder jwtEncoder;
  private final JwtProperties properties;
  private final Clock clock;

  public JwtAccessTokenIssuer(JwtEncoder jwtEncoder, JwtProperties properties, Clock clock) {
    this.jwtEncoder = Objects.requireNonNull(jwtEncoder, "jwtEncoder must not be null");
    this.properties = Objects.requireNonNull(properties, "properties must not be null");
    this.clock = Objects.requireNonNull(clock, "clock must not be null");
  }

  @Override
  public AccessToken issue(User user) {
    Objects.requireNonNull(user, "user must not be null");
    Instant now = clock.instant();
    Instant expiresAt = now.plus(properties.accessTokenTtl());

    JwsHeader header = JwsHeader.with(MacAlgorithm.HS256).build();
    JwtClaimsSet claims =
        JwtClaimsSet.builder()
            .issuer(properties.issuer())
            .subject(user.id().value().toString())
            .issuedAt(now)
            .expiresAt(expiresAt)
            .build();

    Jwt jwt = jwtEncoder.encode(JwtEncoderParameters.from(header, claims));
    return new AccessToken(jwt.getTokenValue(), expiresAt);
  }
}
