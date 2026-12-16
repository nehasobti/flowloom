package io.flowloom.security.identity;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

public final class SignUpService {

  private static final int MIN_PASSWORD_CODE_POINTS = 12;
  private static final int MAX_PASSWORD_CODE_POINTS = 128;
  private static final int MIN_DISPLAY_NAME_LENGTH = 1;
  private static final int MAX_DISPLAY_NAME_LENGTH = 200;

  private final UserRepository userRepository;
  private final PasswordHasher passwordHasher;

  public SignUpService(UserRepository userRepository, PasswordHasher passwordHasher) {
    this.userRepository = Objects.requireNonNull(userRepository, "userRepository must not be null");
    this.passwordHasher = Objects.requireNonNull(passwordHasher, "passwordHasher must not be null");
  }

  public User signUp(SignUpCommand command) {
    Objects.requireNonNull(command, "command must not be null");

    List<FieldViolation> violations = new ArrayList<>();

    EmailAddress email = null;
    try {
      email = EmailAddress.parse(command.email());
    } catch (IllegalArgumentException ex) {
      violations.add(
          new FieldViolation(
              "email", "invalid_email", "Must be a valid email address between 3 and 320 chars"));
    }

    String rawPassword = command.password();
    if (rawPassword == null) {
      violations.add(
          new FieldViolation(
              "password",
              "invalid_password",
              "Password must be between 12 and 128 characters long"));
    } else {
      int codePoints = rawPassword.codePointCount(0, rawPassword.length());
      if (codePoints < MIN_PASSWORD_CODE_POINTS || codePoints > MAX_PASSWORD_CODE_POINTS) {
        violations.add(
            new FieldViolation(
                "password",
                "invalid_password",
                "Password must be between 12 and 128 characters long"));
      }
    }

    String trimmedDisplayName = command.displayName() == null ? null : command.displayName().trim();
    if (trimmedDisplayName == null
        || trimmedDisplayName.codePointCount(0, trimmedDisplayName.length())
            < MIN_DISPLAY_NAME_LENGTH
        || trimmedDisplayName.codePointCount(0, trimmedDisplayName.length())
            > MAX_DISPLAY_NAME_LENGTH
        || trimmedDisplayName.codePoints().anyMatch(Character::isISOControl)) {
      violations.add(
          new FieldViolation(
              "displayName",
              "invalid_display_name",
              "Display name must be between 1 and 200 characters long"));
    }

    if (!violations.isEmpty()) {
      throw new SignUpValidationException(violations);
    }

    String passwordHash = passwordHasher.hash(rawPassword);
    return userRepository.create(new NewUser(email, passwordHash, trimmedDisplayName));
  }
}
