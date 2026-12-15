package io.flowloom.security.session;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.Objects;
import java.util.regex.Pattern;

public record RefreshTokenValue(String value) {

  private static final int RAW_BYTE_LENGTH = 32;
  private static final int ENCODED_LENGTH = 43;
  private static final Pattern BASE64URL_PATTERN = Pattern.compile("^[A-Za-z0-9_-]{43}$");

  public RefreshTokenValue {
    if (value == null
        || value.length() != ENCODED_LENGTH
        || !BASE64URL_PATTERN.matcher(value).matches()) {
      throw new IllegalArgumentException("Invalid refresh token format");
    }
  }

  public static RefreshTokenValue generate(SecureRandom random) {
    Objects.requireNonNull(random, "random must not be null");
    byte[] bytes = new byte[RAW_BYTE_LENGTH];
    random.nextBytes(bytes);
    return new RefreshTokenValue(Base64.getUrlEncoder().withoutPadding().encodeToString(bytes));
  }

  public static RefreshTokenValue parse(String raw) {
    return new RefreshTokenValue(raw);
  }

  @Override
  public String toString() {
    return "RefreshTokenValue[<redacted>]";
  }
}
