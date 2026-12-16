package io.flowloom.api.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "flowloom.security")
public record InvitationProperties(Duration invitationTtl) {

  public InvitationProperties {
    if (invitationTtl == null || invitationTtl.isZero() || invitationTtl.isNegative()) {
      throw new IllegalArgumentException("flowloom.security.invitation-ttl must be positive");
    }
  }
}
