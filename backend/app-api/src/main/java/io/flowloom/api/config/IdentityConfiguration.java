package io.flowloom.api.config;

import io.flowloom.api.security.Argon2PasswordHasher;
import io.flowloom.persistence.identity.JdbcUserRepository;
import io.flowloom.security.identity.LoginService;
import io.flowloom.security.identity.PasswordHasher;
import io.flowloom.security.identity.SignUpService;
import io.flowloom.security.identity.UserRepository;
import java.security.SecureRandom;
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
  SignUpService signUpService(UserRepository userRepository, PasswordHasher passwordHasher) {
    return new SignUpService(userRepository, passwordHasher);
  }

  @Bean
  LoginService loginService(UserRepository userRepository, PasswordHasher passwordHasher) {
    byte[] randomBytes = new byte[32];
    new SecureRandom().nextBytes(randomBytes);
    String dummyHash = passwordHasher.hash(Base64.getEncoder().encodeToString(randomBytes));
    return new LoginService(userRepository, passwordHasher, dummyHash);
  }
}
