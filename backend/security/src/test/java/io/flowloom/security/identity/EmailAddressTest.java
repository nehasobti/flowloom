package io.flowloom.security.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

class EmailAddressTest {

  @Test
  void parseTrimsAndLowerCasesEmail() {
    EmailAddress email = EmailAddress.parse("  Alice@Example.COM ");
    assertEquals("alice@example.com", email.value());
  }

  @ParameterizedTest
  @MethodSource("invalidEmails")
  void parseRejectsInvalidInputs(String invalid) {
    assertThrows(IllegalArgumentException.class, () -> EmailAddress.parse(invalid));
  }

  private static Stream<String> invalidEmails() {
    String tooLong = "a".repeat(309) + "@example.com";
    assertEquals(321, tooLong.length());
    return Stream.of(
        null,
        "",
        "a",
        "no-at.example.com",
        "two@@example.com",
        "a@b",
        "has space@example.com",
        "nu\u0000l@example.com",
        "bell\u0007@example.com",
        tooLong);
  }
}
