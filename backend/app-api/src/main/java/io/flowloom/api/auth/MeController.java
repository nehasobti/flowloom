package io.flowloom.api.auth;

import io.flowloom.api.error.UnauthorizedException;
import io.flowloom.security.identity.User;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.identity.UserRepository;
import java.util.Objects;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class MeController {

  private final UserRepository userRepository;

  public MeController(UserRepository userRepository) {
    this.userRepository = Objects.requireNonNull(userRepository, "userRepository must not be null");
  }

  @GetMapping("/me")
  public SignUpResponse me(@AuthenticationPrincipal Jwt jwt) {
    UUID subjectUuid;
    try {
      subjectUuid = UUID.fromString(jwt.getSubject());
    } catch (IllegalArgumentException | NullPointerException ex) {
      throw new UnauthorizedException();
    }

    User user =
        userRepository.findById(new UserId(subjectUuid)).orElseThrow(UnauthorizedException::new);
    return new SignUpResponse(
        user.id().value(), user.email().value(), user.displayName(), user.createdAt());
  }
}
