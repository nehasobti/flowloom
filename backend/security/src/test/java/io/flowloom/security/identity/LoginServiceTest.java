package io.flowloom.security.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class LoginServiceTest {

  private static final String DUMMY_HASH = "$argon2id$dummy-hash-for-timing";

  private InMemoryUserRepository userRepository;
  private CountingPasswordHasher passwordHasher;
  private LoginService loginService;

  @BeforeEach
  void setUp() {
    userRepository = new InMemoryUserRepository();
    passwordHasher = new CountingPasswordHasher();
    loginService = new LoginService(userRepository, passwordHasher, DUMMY_HASH);
  }

  @Test
  void loginSucceedsWithValidCredentials() {
    User created =
        userRepository.create(
            new NewUser(
                EmailAddress.parse("alice@example.com"),
                passwordHasher.hash("correct-horse-battery"),
                "Alice"));

    User authenticated =
        loginService.login(new LoginCommand("  ALICE@example.com ", "correct-horse-battery"));

    assertEquals(created, authenticated);
    assertEquals(1, passwordHasher.matchCalls.size());
  }

  @Test
  void wrongPasswordThrowsInvalidCredentials() {
    userRepository.create(
        new NewUser(
            EmailAddress.parse("alice@example.com"),
            passwordHasher.hash("correct-horse-battery"),
            "Alice"));

    assertThrows(
        InvalidCredentialsException.class,
        () -> loginService.login(new LoginCommand("alice@example.com", "wrong-password-123")));
    assertEquals(1, passwordHasher.matchCalls.size());
  }

  @Test
  void unknownEmailChecksDummyHashOnceAndThrowsInvalidCredentials() {
    assertThrows(
        InvalidCredentialsException.class,
        () -> loginService.login(new LoginCommand("unknown@example.com", "some-password-123")));

    assertEquals(1, passwordHasher.matchCalls.size());
    assertEquals(DUMMY_HASH, passwordHasher.matchCalls.getFirst());
  }

  @Test
  void nullStoredHashChecksDummyHashOnceAndThrowsInvalidCredentials() {
    User externalUser =
        new User(
            new UserId(UUID.randomUUID()),
            EmailAddress.parse("oauth@example.com"),
            "OAuth User",
            Instant.now());
    userRepository.putExternalUser(externalUser);

    assertThrows(
        InvalidCredentialsException.class,
        () -> loginService.login(new LoginCommand("oauth@example.com", "some-password-123")));

    assertEquals(1, passwordHasher.matchCalls.size());
    assertEquals(DUMMY_HASH, passwordHasher.matchCalls.getFirst());
  }

  @Test
  void unparseableEmailThrowsInvalidCredentials() {
    assertThrows(
        InvalidCredentialsException.class,
        () -> loginService.login(new LoginCommand("not-an-email", "some-password-123")));
    assertEquals(0, passwordHasher.matchCalls.size());
  }

  @Test
  void nullAndEmptyPasswordThrowInvalidCredentials() {
    assertThrows(
        InvalidCredentialsException.class,
        () -> loginService.login(new LoginCommand("alice@example.com", null)));
    assertThrows(
        InvalidCredentialsException.class,
        () -> loginService.login(new LoginCommand("alice@example.com", "")));
    assertEquals(0, passwordHasher.matchCalls.size());
  }

  @Test
  void toStringMethodsDoNotExposeSecrets() {
    String password = "secret-password-value";
    String hash = "$argon2id$secret-hash-value";
    String tokenValue = "eyJhbGciOiJIUzI1NiJ9.secret.signature";

    LoginCommand command = new LoginCommand("alice@example.com", password);
    User user =
        new User(
            new UserId(UUID.randomUUID()),
            EmailAddress.parse("alice@example.com"),
            "Alice",
            Instant.now());
    StoredCredentials credentials = new StoredCredentials(user, hash);
    AccessToken token = new AccessToken(tokenValue, Instant.now().plusSeconds(900));

    assertFalse(command.toString().contains(password));
    assertTrue(command.toString().contains("alice@example.com"));
    assertFalse(credentials.toString().contains(hash));
    assertFalse(token.toString().contains(tokenValue));
  }

  private static final class CountingPasswordHasher implements PasswordHasher {

    private final List<String> matchCalls = new ArrayList<>();

    @Override
    public String hash(String rawPassword) {
      return "hashed::" + rawPassword;
    }

    @Override
    public boolean matches(String rawPassword, String hash) {
      matchCalls.add(hash);
      return hash.equals("hashed::" + rawPassword);
    }
  }

  private static final class InMemoryUserRepository implements UserRepository {

    private final Map<EmailAddress, StoredCredentials> byEmail = new LinkedHashMap<>();
    private final Map<UserId, User> byId = new LinkedHashMap<>();

    @Override
    public User create(NewUser newUser) {
      if (byEmail.containsKey(newUser.email())) {
        throw new EmailAlreadyRegisteredException();
      }
      User user =
          new User(
              new UserId(UUID.randomUUID()), newUser.email(), newUser.displayName(), Instant.now());
      byEmail.put(newUser.email(), new StoredCredentials(user, newUser.passwordHash()));
      byId.put(user.id(), user);
      return user;
    }

    @Override
    public Optional<User> findById(UserId id) {
      return Optional.ofNullable(byId.get(id));
    }

    @Override
    public Optional<User> findByEmail(EmailAddress email) {
      StoredCredentials stored = byEmail.get(email);
      return stored == null ? Optional.empty() : Optional.of(stored.user());
    }

    @Override
    public Optional<StoredCredentials> findCredentialsByEmail(EmailAddress email) {
      return Optional.ofNullable(byEmail.get(email));
    }

    void putExternalUser(User user) {
      byEmail.put(user.email(), new StoredCredentials(user, null));
      byId.put(user.id(), user);
    }
  }
}
