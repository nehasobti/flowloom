package io.flowloom.security.workspace;

import java.util.Locale;
import java.util.regex.Pattern;

public record WorkspaceSlug(String value) {

  private static final int MIN_LENGTH = 1;
  private static final int MAX_LENGTH = 63;
  private static final Pattern SLUG_PATTERN = Pattern.compile("^[a-z0-9]+(-[a-z0-9]+)*$");

  public WorkspaceSlug {
    if (value == null) {
      throw new IllegalArgumentException("Workspace slug must not be null");
    }
    String normalized = value.trim().toLowerCase(Locale.ROOT);
    if (!normalized.equals(value)
        || value.length() < MIN_LENGTH
        || value.length() > MAX_LENGTH
        || !SLUG_PATTERN.matcher(value).matches()) {
      throw new IllegalArgumentException("Invalid workspace slug");
    }
  }

  public static WorkspaceSlug parse(String raw) {
    if (raw == null) {
      throw new IllegalArgumentException("Workspace slug must not be null");
    }
    return new WorkspaceSlug(raw.trim().toLowerCase(Locale.ROOT));
  }

  @Override
  public String toString() {
    return value;
  }
}
