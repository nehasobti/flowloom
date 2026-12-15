package io.flowloom.api.auth;

import io.flowloom.security.identity.AccessToken;
import io.flowloom.security.identity.AccessTokenIssuer;
import io.flowloom.security.identity.LoginCommand;
import io.flowloom.security.identity.LoginService;
import io.flowloom.security.identity.SignUpCommand;
import io.flowloom.security.identity.SignUpService;
import io.flowloom.security.identity.User;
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
  private final AccessTokenIssuer accessTokenIssuer;

  public AuthController(
      SignUpService signUpService, LoginService loginService, AccessTokenIssuer accessTokenIssuer) {
    this.signUpService = Objects.requireNonNull(signUpService, "signUpService must not be null");
    this.loginService = Objects.requireNonNull(loginService, "loginService must not be null");
    this.accessTokenIssuer =
        Objects.requireNonNull(accessTokenIssuer, "accessTokenIssuer must not be null");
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
    AccessToken token = accessTokenIssuer.issue(user);
    return new LoginResponse(token.value(), "Bearer", token.expiresAt());
  }
}
