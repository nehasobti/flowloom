package io.flowloom.api.security;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class Argon2PasswordHasherTest {

  private final Argon2PasswordHasher hasher = new Argon2PasswordHasher();

  @Test
  void hashProducesSaltedArgon2idOutputThatMatchesCorrectPasswordOnly() {
    String rawPassword = "correct-horse-battery-staple";

    String firstHash = hasher.hash(rawPassword);
    String secondHash = hasher.hash(rawPassword);

    assertTrue(firstHash.startsWith("$argon2id$"));
    assertTrue(secondHash.startsWith("$argon2id$"));
    assertNotEquals(firstHash, secondHash);
    assertTrue(hasher.matches(rawPassword, firstHash));
    assertTrue(hasher.matches(rawPassword, secondHash));
    assertFalse(hasher.matches("wrong-password-value", firstHash));
  }
}
