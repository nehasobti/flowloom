package io.flowloom.api.auth;

import io.flowloom.security.identity.LoginCommand;
import io.flowloom.security.identity.LoginService;
import io.flowloom.security.identity.SignUpCommand;
import io.flowloom.security.identity.SignUpService;
import io.flowloom.security.identity.User;
import io.flowloom.security.session.SessionService;
import io.flowloom.security.session.TokenPair;
import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

  private final SignUpService signUpService;
  private final LoginService loginService;
  private final SessionService sessionService;

  public AuthController(
      SignUpService signUpService, LoginService loginService, SessionService sessionService) {
    this.signUpService = Objects.requireNonNull(signUpService, "signUpService must not be null");
    this.loginService = Objects.requireNonNull(loginService, "loginService must not be null");
    this.sessionService = Objects.requireNonNull(sessionService, "sessionService must not be null");
  }

  @PostMapping("/signup")
  @ResponseStatus(HttpStatus.CREATED)
  public SignUpResponse signUp(@RequestBody SignUpRequest request) {
    User created =
        signUpService.signUp(
            new SignUpCommand(request.email(), request.password(), request.displayName()));
    return new SignUpResponse(
        created.id().value(), created.email().value(), created.displayName(), created.createdAt());
  }

  @PostMapping("/login")
  public LoginResponse login(@RequestBody LoginRequest request) {
    User user = loginService.login(new LoginCommand(request.email(), request.password()));
    return toLoginResponse(sessionService.startSession(user));
  }

  @PostMapping("/refresh")
  public LoginResponse refresh(@RequestBody RefreshTokenRequest request) {
    return toLoginResponse(sessionService.refresh(request.refreshToken()));
  }

  @PostMapping("/logout")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void logout(@RequestBody RefreshTokenRequest request) {
    sessionService.logout(request.refreshToken());
  }

  private static LoginResponse toLoginResponse(TokenPair pair) {
    return new LoginResponse(
        pair.accessToken().value(),
        "Bearer",
        pair.accessToken().expiresAt(),
        pair.refreshToken().value(),
        pair.refreshTokenExpiresAt());
  }
}
