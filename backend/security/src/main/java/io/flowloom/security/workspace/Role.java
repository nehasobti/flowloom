package io.flowloom.security.workspace;

public enum Role {
  OWNER("owner"),
  ADMIN("admin"),
  EDITOR("editor"),
  VIEWER("viewer");

  private final String databaseValue;

  Role(String databaseValue) {
    this.databaseValue = databaseValue;
  }

  public String databaseValue() {
    return databaseValue;
  }

  public static Role fromDatabase(String value) {
    if (value == null) {
      throw new IllegalArgumentException("Role must not be null");
    }
    for (Role role : values()) {
      if (role.databaseValue.equals(value)) {
        return role;
      }
    }
    throw new IllegalArgumentException("Unknown role: " + value);
  }
}
