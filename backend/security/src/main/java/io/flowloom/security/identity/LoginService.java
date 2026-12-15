package io.flowloom.security.identity;

import java.util.Objects;
import java.util.Optional;

public final class LoginService {

  private final UserRepository userRepository;
  private final PasswordHasher passwordHasher;
  private final String dummyHash;

  public LoginService(
      UserRepository userRepository, PasswordHasher passwordHasher, String dummyHash) {
    this.userRepository = Objects.requireNonNull(userRepository, "userRepository must not be null");
    this.passwordHasher = Objects.requireNonNull(passwordHasher, "passwordHasher must not be null");
    this.dummyHash = Objects.requireNonNull(dummyHash, "dummyHash must not be null");
    if (dummyHash.isBlank()) {
      throw new IllegalArgumentException("dummyHash must not be blank");
    }
  }

  public User login(LoginCommand command) {
    Objects.requireNonNull(command, "command must not be null");

    EmailAddress email;
    try {
      email = EmailAddress.parse(command.email());
    } catch (IllegalArgumentException ex) {
      throw new InvalidCredentialsException();
    }

    String rawPassword = command.password();
    if (rawPassword == null || rawPassword.isEmpty()) {
      throw new InvalidCredentialsException();
    }

    Optional<StoredCredentials> credentials = userRepository.findCredentialsByEmail(email);
    if (credentials.isEmpty() || credentials.get().passwordHash() == null) {
      passwordHasher.matches(rawPassword, dummyHash);
      throw new InvalidCredentialsException();
    }

    StoredCredentials stored = credentials.get();
    if (!passwordHasher.matches(rawPassword, stored.passwordHash())) {
      throw new InvalidCredentialsException();
    }

    return stored.user();
  }
}
