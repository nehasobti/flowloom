package io.flowloom.api.config;

import io.flowloom.api.security.Argon2PasswordHasher;
import io.flowloom.persistence.identity.JdbcUserRepository;
import io.flowloom.persistence.session.JdbcRefreshTokenRepository;
import io.flowloom.security.identity.AccessTokenIssuer;
import io.flowloom.security.identity.LoginService;
import io.flowloom.security.identity.PasswordHasher;
import io.flowloom.security.identity.SignUpService;
import io.flowloom.security.identity.UserRepository;
import io.flowloom.security.session.RefreshTokenRepository;
import io.flowloom.security.session.SessionService;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.Base64;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;

@Configuration
public class IdentityConfiguration {

  @Bean
  PasswordHasher passwordHasher() {
    return new Argon2PasswordHasher();
  }

  @Bean
  UserRepository userRepository(JdbcClient jdbcClient) {
    return new JdbcUserRepository(jdbcClient);
  }

  @Bean
  RefreshTokenRepository refreshTokenRepository(JdbcClient jdbcClient) {
    return new JdbcRefreshTokenRepository(jdbcClient);
  }

  @Bean
  SignUpService signUpService(UserRepository userRepository, PasswordHasher passwordHasher) {
    return new SignUpService(userRepository, passwordHasher);
  }

  @Bean
  LoginService loginService(
      UserRepository userRepository, PasswordHasher passwordHasher, SecureRandom secureRandom) {
    byte[] randomBytes = new byte[32];
    secureRandom.nextBytes(randomBytes);
    String dummyHash = passwordHasher.hash(Base64.getEncoder().encodeToString(randomBytes));
    return new LoginService(userRepository, passwordHasher, dummyHash);
  }

  @Bean
  SessionService sessionService(
      UserRepository userRepository,
      RefreshTokenRepository refreshTokenRepository,
      AccessTokenIssuer accessTokenIssuer,
      Clock clock,
      SessionProperties sessionProperties,
      SecureRandom secureRandom) {
    return new SessionService(
        userRepository,
        refreshTokenRepository,
        accessTokenIssuer,
        clock,
        sessionProperties.refreshTokenTtl(),
        sessionProperties.refreshTokenReuseGrace(),
        secureRandom);
  }
}
