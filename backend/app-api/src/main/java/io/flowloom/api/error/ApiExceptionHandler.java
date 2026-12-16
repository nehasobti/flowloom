package io.flowloom.api.error;

import io.flowloom.security.identity.EmailAlreadyRegisteredException;
import io.flowloom.security.identity.InvalidCredentialsException;
import io.flowloom.security.identity.SignUpValidationException;
import io.flowloom.security.session.InvalidRefreshTokenException;
import io.flowloom.security.workspace.SlugAlreadyTakenException;
import io.flowloom.security.workspace.UserNotFoundException;
import io.flowloom.security.workspace.WorkspaceValidationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

@RestControllerAdvice
public class ApiExceptionHandler extends ResponseEntityExceptionHandler {

  private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

  @ExceptionHandler(SignUpValidationException.class)
  public ProblemDetail handleValidationFailure(SignUpValidationException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.BAD_REQUEST);
    problem.setTitle("Validation failed");
    problem.setDetail("One or more fields are invalid");
    problem.setProperty("errors", ex.violations());
    return problem;
  }

  @ExceptionHandler(WorkspaceValidationException.class)
  public ProblemDetail handleWorkspaceValidationFailure(WorkspaceValidationException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.BAD_REQUEST);
    problem.setTitle("Validation failed");
    problem.setDetail("One or more fields are invalid");
    problem.setProperty("errors", ex.violations());
    return problem;
  }

  @Override
  protected ResponseEntity<Object> handleHttpMessageNotReadable(
      HttpMessageNotReadableException ex,
      HttpHeaders headers,
      HttpStatusCode status,
      WebRequest request) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.BAD_REQUEST);
    problem.setTitle("Malformed request body");
    problem.setDetail("Request body is missing or contains invalid JSON");
    return createResponseEntity(problem, headers, HttpStatus.BAD_REQUEST, request);
  }

  @ExceptionHandler(EmailAlreadyRegisteredException.class)
  public ProblemDetail handleEmailConflict(EmailAlreadyRegisteredException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.CONFLICT);
    problem.setTitle("Conflict");
    problem.setDetail("Email address is already registered");
    return problem;
  }

  @ExceptionHandler(InvalidCredentialsException.class)
  public ProblemDetail handleInvalidCredentials(InvalidCredentialsException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.UNAUTHORIZED);
    problem.setTitle("Invalid credentials");
    return problem;
  }

  @ExceptionHandler({UnauthorizedException.class, UserNotFoundException.class})
  public ResponseEntity<ProblemDetail> handleUnauthorized(RuntimeException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.UNAUTHORIZED);
    problem.setTitle("Unauthorized");
    return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
        .header(HttpHeaders.WWW_AUTHENTICATE, "Bearer")
        .body(problem);
  }

  @ExceptionHandler(SlugAlreadyTakenException.class)
  public ProblemDetail handleSlugConflict(SlugAlreadyTakenException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.CONFLICT);
    problem.setTitle("Slug already taken");
    return problem;
  }

  @ExceptionHandler(WorkspaceNotFoundException.class)
  public ProblemDetail handleWorkspaceNotFound(WorkspaceNotFoundException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.NOT_FOUND);
    problem.setTitle("Workspace not found");
    return problem;
  }

  @ExceptionHandler(InvalidRefreshTokenException.class)
  public ProblemDetail handleInvalidRefreshToken(InvalidRefreshTokenException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.BAD_REQUEST);
    problem.setTitle("Invalid refresh token");
    return problem;
  }

  @ExceptionHandler(Exception.class)
  public ProblemDetail handleUnexpectedException(Exception ex) {
    log.error("Unhandled exception during request processing", ex);
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.INTERNAL_SERVER_ERROR);
    problem.setTitle("Internal error");
    return problem;
  }
}
