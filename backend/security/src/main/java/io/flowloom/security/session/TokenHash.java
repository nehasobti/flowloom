package io.flowloom.security.session;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.Objects;

public final class TokenHash {

  private static final int HASH_LENGTH = 32;

  private final byte[] value;

  private TokenHash(byte[] value) {
    this.value = value;
  }

  public static TokenHash sha256(RefreshTokenValue token) {
    Objects.requireNonNull(token, "token must not be null");
    try {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      return new TokenHash(digest.digest(token.value().getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException ex) {
      throw new IllegalStateException("SHA-256 algorithm unavailable", ex);
    }
  }

  public static TokenHash of(byte[] bytes) {
    Objects.requireNonNull(bytes, "bytes must not be null");
    if (bytes.length != HASH_LENGTH) {
      throw new IllegalArgumentException("Token hash must be exactly 32 bytes");
    }
    return new TokenHash(bytes.clone());
  }

  public byte[] bytes() {
    return value.clone();
  }

  @Override
  public boolean equals(Object o) {
    if (this == o) {
      return true;
    }
    if (!(o instanceof TokenHash other)) {
      return false;
    }
    return Arrays.equals(value, other.value);
  }

  @Override
  public int hashCode() {
    return Arrays.hashCode(value);
  }

  @Override
  public String toString() {
    return "TokenHash[<redacted>]";
  }
}
