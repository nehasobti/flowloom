package io.flowloom.api.security;

import io.flowloom.security.identity.PasswordHasher;
import java.util.Objects;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;

public final class Argon2PasswordHasher implements PasswordHasher {

  private final Argon2PasswordEncoder encoder;

  public Argon2PasswordHasher() {
    this.encoder = Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8();
  }

  @Override
  public String hash(String rawPassword) {
    Objects.requireNonNull(rawPassword, "rawPassword must not be null");
    return encoder.encode(rawPassword);
  }

  @Override
  public boolean matches(String rawPassword, String hash) {
    Objects.requireNonNull(rawPassword, "rawPassword must not be null");
    Objects.requireNonNull(hash, "hash must not be null");
    return encoder.matches(rawPassword, hash);
  }
}
