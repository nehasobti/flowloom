package io.flowloom.security.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class SignUpServiceTest {

  private InMemoryUserRepository userRepository;
  private SignUpService signUpService;

  @BeforeEach
  void setUp() {
    userRepository = new InMemoryUserRepository();
    PasswordHasher stubHasher =
        new PasswordHasher() {
          @Override
          public String hash(String rawPassword) {
            return "hashed::" + rawPassword;
          }

          @Override
          public boolean matches(String rawPassword, String hash) {
            return hash.equals("hashed::" + rawPassword);
          }
        };
    signUpService = new SignUpService(userRepository, stubHasher);
  }

  @Test
  void happyPathStoresHashNotRawPassword() {
    String rawPassword = "correct-horse-battery";
    User created =
        signUpService.signUp(new SignUpCommand("  Alice@Example.COM ", rawPassword, "  Alice  "));

    assertEquals("alice@example.com", created.email().value());
    assertEquals("Alice", created.displayName());
    assertEquals(1, userRepository.storedCount());

    String storedHash = userRepository.storedPasswordHash(created.email());
    assertNotEquals(rawPassword, storedHash);
    assertEquals("hashed::" + rawPassword, storedHash);
  }

  @Test
  void threeInvalidFieldsProduceThreeViolationsInOneException() {
    SignUpValidationException ex =
        assertThrows(
            SignUpValidationException.class,
            () -> signUpService.signUp(new SignUpCommand("not-an-email", "short", "   ")));

    List<FieldViolation> violations = ex.violations();
    assertEquals(3, violations.size());
    assertEquals("email", violations.get(0).field());
    assertEquals("invalid_email", violations.get(0).code());
    assertEquals("password", violations.get(1).field());
    assertEquals("invalid_password", violations.get(1).code());
    assertEquals("displayName", violations.get(2).field());
    assertEquals("invalid_display_name", violations.get(2).code());
    assertEquals(0, userRepository.storedCount());
  }

  @Test
  void passwordLengthBoundariesElevenAndOneTwentyNineAreRejected() {
    SignUpValidationException tooShort =
        assertThrows(
            SignUpValidationException.class,
            () -> signUpService.signUp(new SignUpCommand("a@example.com", "p".repeat(11), "User")));
    assertEquals(1, tooShort.violations().size());
    assertEquals("password", tooShort.violations().getFirst().field());
    assertEquals("invalid_password", tooShort.violations().getFirst().code());

    SignUpValidationException tooLong =
        assertThrows(
            SignUpValidationException.class,
            () ->
                signUpService.signUp(new SignUpCommand("a@example.com", "p".repeat(129), "User")));
    assertEquals(1, tooLong.violations().size());
    assertEquals("password", tooLong.violations().getFirst().field());
    assertEquals("invalid_password", tooLong.violations().getFirst().code());
    assertEquals(0, userRepository.storedCount());
  }

  @Test
  void passwordLengthBoundariesTwelveAndOneTwentyEightAreAccepted() {
    User minUser =
        signUpService.signUp(new SignUpCommand("min@example.com", "p".repeat(12), "Min User"));
    User maxUser =
        signUpService.signUp(new SignUpCommand("max@example.com", "p".repeat(128), "Max User"));

    assertEquals("min@example.com", minUser.email().value());
    assertEquals("max@example.com", maxUser.email().value());
    assertEquals(2, userRepository.storedCount());
  }

  @Test
  void displayNameOfOnlySpacesIsRejectedAndNothingIsStored() {
    SignUpValidationException ex =
        assertThrows(
            SignUpValidationException.class,
            () ->
                signUpService.signUp(
                    new SignUpCommand("user@example.com", "valid-password-123", "     ")));

    assertEquals(1, ex.violations().size());
    assertEquals("displayName", ex.violations().getFirst().field());
    assertEquals("invalid_display_name", ex.violations().getFirst().code());
    assertEquals(0, userRepository.storedCount());
  }

  @Test
  void displayNameWithControlCharactersIsRejectedAndNothingIsStored() {
    for (String invalidName : List.of("a\u0000b", "a\u001bb")) {
      SignUpValidationException ex =
          assertThrows(
              SignUpValidationException.class,
              () ->
                  signUpService.signUp(
                      new SignUpCommand("user@example.com", "valid-password-123", invalidName)));

      assertEquals(1, ex.violations().size());
      assertEquals("displayName", ex.violations().getFirst().field());
      assertEquals("invalid_display_name", ex.violations().getFirst().code());
    }
    assertEquals(0, userRepository.storedCount());
  }

  @Test
  void passwordLengthCountsNonBmpUnicodeCodePoints() {
    String emoji = "\uD83D\uDE00"; // U+1F600

    SignUpValidationException eleven =
        assertThrows(
            SignUpValidationException.class,
            () ->
                signUpService.signUp(
                    new SignUpCommand("emoji@example.com", emoji.repeat(11), "Emoji User")));
    assertEquals(1, eleven.violations().size());
    assertEquals("password", eleven.violations().getFirst().field());
    assertEquals("invalid_password", eleven.violations().getFirst().code());
    assertEquals(0, userRepository.storedCount());

    User twelve =
        signUpService.signUp(
            new SignUpCommand("emoji@example.com", emoji.repeat(12), "Emoji User"));
    assertEquals("emoji@example.com", twelve.email().value());
    assertEquals(1, userRepository.storedCount());
  }

  @Test
  void displayNameLengthCountsNonBmpUnicodeCodePoints() {
    String emoji = "\uD83D\uDE00";
    String twoHundred = emoji.repeat(200);
    String twoHundredOne = emoji.repeat(201);

    User created =
        signUpService.signUp(
            new SignUpCommand("emoji-name@example.com", "valid-password-123", twoHundred));
    assertEquals(twoHundred, created.displayName());

    SignUpValidationException ex =
        assertThrows(
            SignUpValidationException.class,
            () ->
                signUpService.signUp(
                    new SignUpCommand(
                        "emoji-name-2@example.com", "valid-password-123", twoHundredOne)));
    assertEquals(1, ex.violations().size());
    assertEquals("displayName", ex.violations().getFirst().field());
    assertEquals("invalid_display_name", ex.violations().getFirst().code());
    assertEquals(1, userRepository.storedCount());
  }

  @Test
  void signUpCommandToStringDoesNotExposePassword() {
    String secret = "super-secret-password-99";
    SignUpCommand command = new SignUpCommand("user@example.com", secret, "User");
    String rendered = command.toString();

    assertFalse(rendered.contains(secret));
    assertTrue(rendered.contains("user@example.com"));
  }

  private static final class InMemoryUserRepository implements UserRepository {

    private final Map<EmailAddress, StoredRecord> usersByEmail = new LinkedHashMap<>();

    @Override
    public User create(NewUser newUser) {
      if (usersByEmail.containsKey(newUser.email())) {
        throw new EmailAlreadyRegisteredException();
      }
      User user =
          new User(
              new UserId(UUID.randomUUID()), newUser.email(), newUser.displayName(), Instant.now());
      usersByEmail.put(newUser.email(), new StoredRecord(user, newUser.passwordHash()));
      return user;
    }

    @Override
    public Optional<User> findById(UserId id) {
      return usersByEmail.values().stream()
          .map(StoredRecord::user)
          .filter(user -> user.id().equals(id))
          .findFirst();
    }

    @Override
    public Optional<User> findByEmail(EmailAddress email) {
      StoredRecord stored = usersByEmail.get(email);
      return stored == null ? Optional.empty() : Optional.of(stored.user());
    }

    @Override
    public Optional<StoredCredentials> findCredentialsByEmail(EmailAddress email) {
      StoredRecord stored = usersByEmail.get(email);
      return stored == null
          ? Optional.empty()
          : Optional.of(new StoredCredentials(stored.user(), stored.passwordHash()));
    }

    int storedCount() {
      return usersByEmail.size();
    }

    String storedPasswordHash(EmailAddress email) {
      return usersByEmail.get(email).passwordHash();
    }

    private record StoredRecord(User user, String passwordHash) {}
  }
}
