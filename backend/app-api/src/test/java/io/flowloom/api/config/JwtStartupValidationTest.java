package io.flowloom.api.config;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Base64;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;

class JwtStartupValidationTest {

  private final ApplicationContextRunner contextRunner =
      new ApplicationContextRunner().withUserConfiguration(JwtConfigOnly.class);

  @Test
  void contextFailsToStartWhenSecretIsEmpty() {
    contextRunner
        .withPropertyValues(
            "flowloom.security.jwt.secret=",
            "flowloom.security.jwt.issuer=flowloom",
            "flowloom.security.jwt.access-token-ttl=15m")
        .run(context -> {
          assertNotNull(context.getStartupFailure());
          assertTrue(
              hasCauseContaining(context.getStartupFailure(), "must be set"),
              () -> "Unexpected failure: " + context.getStartupFailure());
        });
  }

  @Test
  void contextFailsToStartWhenSecretIsShorterThan32Bytes() {
    String shortSecret = Base64.getEncoder().encodeToString(new byte[31]);
    contextRunner
        .withPropertyValues(
            "flowloom.security.jwt.secret=" + shortSecret,
            "flowloom.security.jwt.issuer=flowloom",
            "flowloom.security.jwt.access-token-ttl=15m")
        .run(context -> {
          assertNotNull(context.getStartupFailure());
          assertTrue(
              hasCauseContaining(context.getStartupFailure(), "at least 32 bytes"),
              () -> "Unexpected failure: " + context.getStartupFailure());
        });
  }

  @Test
  void contextFailsToStartWhenSecretIsNotValidBase64() {
    contextRunner
        .withPropertyValues(
            "flowloom.security.jwt.secret=***not-valid-base64***",
            "flowloom.security.jwt.issuer=flowloom",
            "flowloom.security.jwt.access-token-ttl=15m")
        .run(context -> {
          assertNotNull(context.getStartupFailure());
          assertTrue(
              hasCauseContaining(context.getStartupFailure(), "valid base64"),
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
  @EnableConfigurationProperties(JwtProperties.class)
  static class JwtConfigOnly {}
}
