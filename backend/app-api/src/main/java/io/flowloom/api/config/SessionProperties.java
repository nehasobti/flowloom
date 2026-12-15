package io.flowloom.api.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "flowloom.security")
public record SessionProperties(Duration refreshTokenTtl, Duration refreshTokenReuseGrace) {

  public SessionProperties {
    if (refreshTokenTtl == null || refreshTokenTtl.isZero() || refreshTokenTtl.isNegative()) {
      throw new IllegalArgumentException("flowloom.security.refresh-token-ttl must be positive");
    }
    if (refreshTokenReuseGrace == null || refreshTokenReuseGrace.isNegative()) {
      throw new IllegalArgumentException(
          "flowloom.security.refresh-token-reuse-grace must be zero or positive");
    }
    if (refreshTokenReuseGrace.compareTo(refreshTokenTtl) >= 0) {
      throw new IllegalArgumentException(
          "flowloom.security.refresh-token-reuse-grace must be shorter than"
              + " flowloom.security.refresh-token-ttl");
    }
  }
}
