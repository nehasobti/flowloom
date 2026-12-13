package io.flowloom.security.identity;

import java.util.Locale;
import java.util.regex.Pattern;

public record EmailAddress(String value) {

  private static final int MIN_LENGTH = 3;
  private static final int MAX_LENGTH = 320;
  private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");

  public EmailAddress {
    if (value == null) {
      throw new IllegalArgumentException("Email address must not be null");
    }
    String normalized = value.trim().toLowerCase(Locale.ROOT);
    if (!normalized.equals(value)
        || value.length() < MIN_LENGTH
        || value.length() > MAX_LENGTH
        || value.codePoints().anyMatch(Character::isISOControl)
        || !EMAIL_PATTERN.matcher(value).matches()) {
      throw new IllegalArgumentException("Invalid email address");
    }
  }

  public static EmailAddress parse(String raw) {
    if (raw == null) {
      throw new IllegalArgumentException("Email address must not be null");
    }
    return new EmailAddress(raw.trim().toLowerCase(Locale.ROOT));
  }

  @Override
  public String toString() {
    return value;
  }
}
