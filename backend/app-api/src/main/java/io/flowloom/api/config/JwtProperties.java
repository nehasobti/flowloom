package io.flowloom.api.config;

import java.time.Duration;
import java.util.Base64;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "flowloom.security.jwt")
public record JwtProperties(String secret, String issuer, Duration accessTokenTtl) {

  private static final int MIN_SECRET_BYTES = 32;

  public JwtProperties {
    if (secret == null || secret.isBlank()) {
      throw new IllegalArgumentException(
          "flowloom.security.jwt.secret (FLOWLOOM_JWT_SECRET) must be set and non-blank");
    }
    byte[] decoded;
    try {
      decoded = Base64.getDecoder().decode(secret);
    } catch (IllegalArgumentException ex) {
      throw new IllegalArgumentException(
          "flowloom.security.jwt.secret (FLOWLOOM_JWT_SECRET) must be valid base64", ex);
    }
    if (decoded.length < MIN_SECRET_BYTES) {
      throw new IllegalArgumentException(
          "flowloom.security.jwt.secret (FLOWLOOM_JWT_SECRET) must decode to at least "
              + MIN_SECRET_BYTES
              + " bytes");
    }
    if (issuer == null || issuer.isBlank()) {
      throw new IllegalArgumentException("flowloom.security.jwt.issuer must be set and non-blank");
    }
    if (accessTokenTtl == null || accessTokenTtl.isZero() || accessTokenTtl.isNegative()) {
      throw new IllegalArgumentException("flowloom.security.jwt.access-token-ttl must be positive");
    }
  }

  public SecretKey signingKey() {
    byte[] decoded = Base64.getDecoder().decode(secret);
    return new SecretKeySpec(decoded, "HmacSHA256");
  }

  @Override
  public String toString() {
    return "JwtProperties[secret=<redacted>, issuer="
        + issuer
        + ", accessTokenTtl="
        + accessTokenTtl
        + "]";
  }
}
