package io.flowloom.api.config;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;

class SessionPropertiesValidationTest {

  private final ApplicationContextRunner contextRunner =
      new ApplicationContextRunner().withUserConfiguration(SessionConfigOnly.class);

  @Test
  void contextFailsToStartWhenGraceIsLongerThanRefreshTokenTtl() {
    contextRunner
        .withPropertyValues(
            "flowloom.security.refresh-token-ttl=10m",
            "flowloom.security.refresh-token-reuse-grace=15m")
        .run(context -> {
          assertNotNull(context.getStartupFailure());
          assertTrue(
              hasCauseContaining(context.getStartupFailure(), "shorter than"),
              () -> "Unexpected failure: " + context.getStartupFailure());
        });
  }

  @Test
  void contextFailsToStartWhenGraceIsNegative() {
    contextRunner
        .withPropertyValues(
            "flowloom.security.refresh-token-ttl=30d",
            "flowloom.security.refresh-token-reuse-grace=-1s")
        .run(context -> {
          assertNotNull(context.getStartupFailure());
          assertTrue(
              hasCauseContaining(context.getStartupFailure(), "zero or positive"),
              () -> "Unexpected failure: " + context.getStartupFailure());
        });
  }

  private static boolean hasCauseContaining(Throwable throwable, String snippet) {
    Throwable current = throwable;
    while (current != null) {
      if (current.getMessage() != null && current.getMessage().contains(snippet)) {
        return true;
      }
      current = current.getCause();
    }
    return false;
  }

  @Configuration
  @EnableConfigurationProperties(SessionProperties.class)
  static class SessionConfigOnly {}
}
