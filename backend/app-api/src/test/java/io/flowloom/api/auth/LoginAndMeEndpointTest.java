package io.flowloom.api.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.PlainJWT;
import com.nimbusds.jwt.SignedJWT;
import io.flowloom.api.config.JwtProperties;
import io.flowloom.persistence.PostgresTestImages;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers
class LoginAndMeEndpointTest {

  @Container @ServiceConnection
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @LocalServerPort private int port;

  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private JwtProperties jwtProperties;
  @Autowired private JsonMapper jsonMapper;

  private RestTestClient client;

  @BeforeEach
  void setUp() {
    jdbcTemplate.execute(
        "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users");
    client = RestTestClient.bindToServer().baseUrl("http://localhost:" + port).build();
  }

  @Test
  void signUpLoginAndFetchMeSucceedsAndTokenHasExpectedClaims() throws Exception {
    SignUpResponse created = signUp("alice@example.com", "correct-horse-battery", "Alice");

    Instant beforeLogin = Instant.now();
    LoginResponse login =
        client
            .post()
            .uri("/api/v1/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {
                  "email": "ALICE@example.com",
                  "password": "correct-horse-battery"
                }
                """)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(LoginResponse.class)
            .returnResult()
            .getResponseBody();
    Instant afterLogin = Instant.now();

    assertNotNull(login);
    assertEquals("Bearer", login.tokenType());
    assertNotNull(login.accessToken());
    assertNotNull(login.expiresAt());
    Duration ttlFromBefore = Duration.between(beforeLogin, login.expiresAt());
    Duration ttlFromAfter = Duration.between(afterLogin, login.expiresAt());
    assertTrue(ttlFromBefore.toSeconds() >= 895 && ttlFromAfter.toSeconds() <= 905);

    SignedJWT parsed = SignedJWT.parse(login.accessToken());
    assertEquals(JWSAlgorithm.HS256, parsed.getHeader().getAlgorithm());
    assertEquals(Set.of("iss", "sub", "iat", "exp"), parsed.getJWTClaimsSet().getClaims().keySet());
    assertEquals("flowloom", parsed.getJWTClaimsSet().getIssuer());
    assertEquals(created.id().toString(), parsed.getJWTClaimsSet().getSubject());

    client
        .get()
        .uri("/api/v1/me")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + login.accessToken())
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.id")
        .isEqualTo(created.id().toString())
        .jsonPath("$.email")
        .isEqualTo("alice@example.com")
        .jsonPath("$.displayName")
        .isEqualTo("Alice")
        .jsonPath("$.createdAt")
        .isEqualTo(created.createdAt().toString());
  }

  @Test
  void meReturns401WhenUserNoLongerExists() {
    SignUpResponse created = signUp("gone@example.com", "correct-horse-battery", "Gone User");
    LoginResponse login = login("gone@example.com", "correct-horse-battery");

    jdbcTemplate.update("DELETE FROM users WHERE id = ?", created.id());

    client
        .get()
        .uri("/api/v1/me")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + login.accessToken())
        .exchange()
        .expectStatus()
        .isUnauthorized()
        .expectHeader()
        .valueEquals(HttpHeaders.WWW_AUTHENTICATE, "Bearer")
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
  }

  @Test
  void wrongPasswordAndUnknownEmailReturnIdentical401ProblemJsonBodies() {
    signUp("alice@example.com", "correct-horse-battery", "Alice");

    String wrongPasswordBody =
        client
            .post()
            .uri("/api/v1/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {
                  "email": "alice@example.com",
                  "password": "wrong-password-value"
                }
                """)
            .exchange()
            .expectStatus()
            .isUnauthorized()
            .expectHeader()
            .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
            .expectBody(String.class)
            .returnResult()
            .getResponseBody();

    String unknownEmailBody =
        client
            .post()
            .uri("/api/v1/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {
                  "email": "nobody@example.com",
                  "password": "wrong-password-value"
                }
                """)
            .exchange()
            .expectStatus()
            .isUnauthorized()
            .expectHeader()
            .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
            .expectBody(String.class)
            .returnResult()
            .getResponseBody();

    assertNotNull(wrongPasswordBody);
    assertEquals(wrongPasswordBody, unknownEmailBody);
    assertTrue(wrongPasswordBody.contains("Invalid credentials"));
  }

  @Test
  void meRejectsInvalidOrMissingTokensWith401ProblemJson() throws Exception {
    SignUpResponse created = signUp("alice@example.com", "correct-horse-battery", "Alice");
    LoginResponse valid = login("alice@example.com", "correct-horse-battery");

    // 1. No token
    String noTokenBody =
        client
            .get()
            .uri("/api/v1/me")
            .exchange()
            .expectStatus()
            .isUnauthorized()
            .expectHeader()
            .valueEquals(HttpHeaders.WWW_AUTHENTICATE, "Bearer")
            .expectHeader()
            .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
            .expectBody(String.class)
            .returnResult()
            .getResponseBody();
    assertUnauthorizedProblemShape(noTokenBody);

    // 2. Garbage token
    assertMeUnauthorized("not-a-jwt");

    // 3. One character of signature changed
    String tampered = tamperLastChar(valid.accessToken());
    assertMeUnauthorized(tampered);

    // 4. Signed with a different secret
    byte[] otherSecret = "fedcba9876543210fedcba9876543210".getBytes(StandardCharsets.UTF_8);
    String wrongSecretToken =
        signHs256(
            otherSecret,
            new JWTClaimsSet.Builder()
                .issuer("flowloom")
                .subject(created.id().toString())
                .issueTime(Date.from(Instant.now()))
                .expirationTime(Date.from(Instant.now().plusSeconds(900)))
                .build());
    assertMeUnauthorized(wrongSecretToken);

    // 5. Wrong issuer
    String wrongIssuerToken =
        signHs256(
            jwtProperties.signingKey().getEncoded(),
            new JWTClaimsSet.Builder()
                .issuer("other")
                .subject(created.id().toString())
                .issueTime(Date.from(Instant.now()))
                .expirationTime(Date.from(Instant.now().plusSeconds(900)))
                .build());
    assertMeUnauthorized(wrongIssuerToken);

    // 6. Expired token (beyond default 60s clock skew)
    String expiredToken =
        signHs256(
            jwtProperties.signingKey().getEncoded(),
            new JWTClaimsSet.Builder()
                .issuer("flowloom")
                .subject(created.id().toString())
                .issueTime(Date.from(Instant.now().minusSeconds(600)))
                .expirationTime(Date.from(Instant.now().minusSeconds(120)))
                .build());
    assertMeUnauthorized(expiredToken);

    // 7. Unsigned alg=none token
    String noneToken =
        new PlainJWT(
                new JWTClaimsSet.Builder()
                    .issuer("flowloom")
                    .subject(created.id().toString())
                    .issueTime(Date.from(Instant.now()))
                    .expirationTime(Date.from(Instant.now().plusSeconds(900)))
                    .build())
            .serialize();
    assertMeUnauthorized(noneToken);

    // 8. Signed with real key, missing exp
    String missingExpToken =
        signHs256(
            jwtProperties.signingKey().getEncoded(),
            new JWTClaimsSet.Builder()
                .issuer("flowloom")
                .subject(created.id().toString())
                .issueTime(Date.from(Instant.now()))
                .build());
    assertMeUnauthorized(missingExpToken);

    // 9. Signed with real key, missing iat
    String missingIatToken =
        signHs256(
            jwtProperties.signingKey().getEncoded(),
            new JWTClaimsSet.Builder()
                .issuer("flowloom")
                .subject(created.id().toString())
                .expirationTime(Date.from(Instant.now().plusSeconds(900)))
                .build());
    assertMeUnauthorized(missingIatToken);

    // 10. Signed with real key, missing sub
    String missingSubToken =
        signHs256(
            jwtProperties.signingKey().getEncoded(),
            new JWTClaimsSet.Builder()
                .issuer("flowloom")
                .issueTime(Date.from(Instant.now()))
                .expirationTime(Date.from(Instant.now().plusSeconds(900)))
                .build());
    assertMeUnauthorized(missingSubToken);
  }

  @Test
  void publicEndpointsWorkWithoutTokenAndEnvIsNotExposed() {
    client.get().uri("/actuator/health").exchange().expectStatus().isOk();

    client
        .get()
        .uri("/actuator/env")
        .exchange()
        .expectStatus()
        .value(status -> assertTrue(status == 401 || status == 404));

    SignUpResponse created = signUp("public@example.com", "correct-horse-battery", "Public User");
    assertNotNull(created.id());

    LoginResponse login = login("public@example.com", "correct-horse-battery");
    client
        .get()
        .uri("/actuator/env")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + login.accessToken())
        .exchange()
        .expectStatus()
        .isEqualTo(HttpStatus.NOT_FOUND);
  }

  @Test
  void loginRequestToStringDoesNotExposePassword() {
    String secret = "my-login-secret-password";
    LoginRequest request = new LoginRequest("alice@example.com", secret);
    assertFalse(request.toString().contains(secret));
  }

  @Test
  void loginReturnsRefreshTokenAndRefreshRotatesIntoWorkingAccessToken() {
    SignUpResponse created = signUp("refresh@example.com", "correct-horse-battery", "Refresh User");
    LoginResponse login = login("refresh@example.com", "correct-horse-battery");

    assertNotNull(login.refreshToken());
    assertEquals(43, login.refreshToken().length());
    assertNotNull(login.refreshTokenExpiresAt());
    assertFalse(login.toString().contains(login.accessToken()));
    assertFalse(login.toString().contains(login.refreshToken()));

    List<byte[]> storedHashes =
        jdbcTemplate.queryForList("SELECT token_hash FROM refresh_tokens", byte[].class);
    assertEquals(1, storedHashes.size());
    assertFalse(
        Arrays.equals(
            storedHashes.getFirst(), login.refreshToken().getBytes(StandardCharsets.UTF_8)));

    LoginResponse refreshed =
        client
            .post()
            .uri("/api/v1/auth/refresh")
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"refreshToken\":\"%s\"}".formatted(login.refreshToken()))
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(LoginResponse.class)
            .returnResult()
            .getResponseBody();

    assertNotNull(refreshed);
    assertEquals("Bearer", refreshed.tokenType());
    assertNotNull(refreshed.refreshToken());
    assertFalse(login.refreshToken().equals(refreshed.refreshToken()));

    client
        .get()
        .uri("/api/v1/me")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + refreshed.accessToken())
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.id")
        .isEqualTo(created.id().toString())
        .jsonPath("$.email")
        .isEqualTo("refresh@example.com");
  }

  @Test
  void reusingOldRefreshTokenRevokesFamilyAndRejectsNewestToken() {
    signUp("reuse@example.com", "correct-horse-battery", "Reuse User");
    LoginResponse first = login("reuse@example.com", "correct-horse-battery");

    LoginResponse second =
        client
            .post()
            .uri("/api/v1/auth/refresh")
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"refreshToken\":\"%s\"}".formatted(first.refreshToken()))
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(LoginResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(second);

    // Replay the old token -> 400 and revokes the family
    client
        .post()
        .uri("/api/v1/auth/refresh")
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"refreshToken\":\"%s\"}".formatted(first.refreshToken()))
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.title")
        .isEqualTo("Invalid refresh token");

    // Newest token from the same family must now also fail
    client
        .post()
        .uri("/api/v1/auth/refresh")
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"refreshToken\":\"%s\"}".formatted(second.refreshToken()))
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.title")
        .isEqualTo("Invalid refresh token");
  }

  @Test
  void logoutRevokesOnlyItsOwnFamilyAndIgnoresUnknownToken() {
    signUp("logout@example.com", "correct-horse-battery", "Logout User");
    LoginResponse sessionA = login("logout@example.com", "correct-horse-battery");
    LoginResponse sessionB = login("logout@example.com", "correct-horse-battery");

    client
        .post()
        .uri("/api/v1/auth/logout")
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"refreshToken\":\"%s\"}".formatted(sessionA.refreshToken()))
        .exchange()
        .expectStatus()
        .isNoContent();

    // Session A's refresh token is now rejected
    client
        .post()
        .uri("/api/v1/auth/refresh")
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"refreshToken\":\"%s\"}".formatted(sessionA.refreshToken()))
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.title")
        .isEqualTo("Invalid refresh token");

    // Session B (separate family) still refreshes cleanly
    client
        .post()
        .uri("/api/v1/auth/refresh")
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"refreshToken\":\"%s\"}".formatted(sessionB.refreshToken()))
        .exchange()
        .expectStatus()
        .isOk();

    // Logout with an unknown token still returns 204
    client
        .post()
        .uri("/api/v1/auth/logout")
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"refreshToken\":\"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\"}")
        .exchange()
        .expectStatus()
        .isNoContent();
  }

  @Test
  void refreshRejectsGarbageEmptyAndMissingFieldWith400ProblemJson() {
    for (String payload :
        List.of("{\"refreshToken\":\"not-a-token\"}", "{\"refreshToken\":\"\"}", "{}")) {
      client
          .post()
          .uri("/api/v1/auth/refresh")
          .contentType(MediaType.APPLICATION_JSON)
          .body(payload)
          .exchange()
          .expectStatus()
          .isBadRequest()
          .expectHeader()
          .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
          .expectBody()
          .jsonPath("$.title")
          .isEqualTo("Invalid refresh token");
    }
  }

  private void assertMeUnauthorized(String token) {
    String body =
        client
            .get()
            .uri("/api/v1/me")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .exchange()
            .expectStatus()
            .isUnauthorized()
            .expectHeader()
            .valueEquals(HttpHeaders.WWW_AUTHENTICATE, "Bearer")
            .expectHeader()
            .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
            .expectBody(String.class)
            .returnResult()
            .getResponseBody();
    assertUnauthorizedProblemShape(body);
  }

  private void assertUnauthorizedProblemShape(String body) {
    assertNotNull(body);
    JsonNode json = jsonMapper.readTree(body);
    Set<String> keys = Set.copyOf(json.propertyNames());
    assertTrue(
        keys.equals(Set.of("status", "title")) || keys.equals(Set.of("type", "status", "title")),
        () -> "Unexpected problem JSON keys: " + keys + " in " + body);
    assertEquals(401, json.get("status").intValue());
    assertEquals("Unauthorized", json.get("title").stringValue());
  }

  private SignUpResponse signUp(String email, String password, String displayName) {
    SignUpResponse response =
        client
            .post()
            .uri("/api/v1/auth/signup")
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {
                  "email": "%s",
                  "password": "%s",
                  "displayName": "%s"
                }
                """
                    .formatted(email, password, displayName))
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(SignUpResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(response);
    return response;
  }

  private LoginResponse login(String email, String password) {
    LoginResponse response =
        client
            .post()
            .uri("/api/v1/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {
                  "email": "%s",
                  "password": "%s"
                }
                """
                    .formatted(email, password))
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(LoginResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(response);
    return response;
  }

  private static String signHs256(byte[] secret, JWTClaimsSet claims) throws Exception {
    SignedJWT jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), claims);
    jwt.sign(new MACSigner(secret));
    return jwt.serialize();
  }

  private static String tamperLastChar(String token) {
    char last = token.charAt(token.length() - 1);
    char replacement = last == 'A' ? 'B' : 'A';
    return token.substring(0, token.length() - 1) + replacement;
  }
}
