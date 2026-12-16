package io.flowloom.api.security;

import io.flowloom.api.error.UnauthorizedException;
import io.flowloom.security.identity.UserId;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;

public final class AuthenticatedUser {

  private AuthenticatedUser() {}

  public static UserId userIdFrom(Jwt jwt) {
    if (jwt == null || jwt.getSubject() == null) {
      throw new UnauthorizedException();
    }
    try {
      return new UserId(UUID.fromString(jwt.getSubject()));
    } catch (IllegalArgumentException ex) {
      throw new UnauthorizedException();
    }
  }
}
