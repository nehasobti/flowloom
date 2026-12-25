package io.flowloom.api.error;

import io.flowloom.api.expression.ExpressionValidationException;
import io.flowloom.api.workflow.GraphErrorResponse;
import io.flowloom.api.workflow.InvalidGraphPayloadException;
import io.flowloom.api.workflow.PayloadTooLargeException;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.security.identity.EmailAlreadyRegisteredException;
import io.flowloom.security.identity.InvalidCredentialsException;
import io.flowloom.security.identity.SignUpValidationException;
import io.flowloom.security.run.NoManualTriggerException;
import io.flowloom.security.run.RunInvalidWorkflowException;
import io.flowloom.security.run.RunNotFoundException;
import io.flowloom.security.run.StepNotFoundException;
import io.flowloom.security.run.TriggerStepNotTestableException;
import io.flowloom.security.run.UnsupportedNodeException;
import io.flowloom.security.session.InvalidRefreshTokenException;
import io.flowloom.security.webhook.InvalidWebhookNodeException;
import io.flowloom.security.webhook.WebhookNotFoundException;
import io.flowloom.security.webhook.WebhookWorkflowInvalidException;
import io.flowloom.security.webhook.WebhookWorkflowNotPublishedException;
import io.flowloom.security.workflow.WorkflowForbiddenException;
import io.flowloom.security.workflow.WorkflowNotFoundException;
import io.flowloom.security.workflow.WorkflowNothingToPublishException;
import io.flowloom.security.workflow.WorkflowRevisionConflictException;
import io.flowloom.security.workflow.WorkflowValidationException;
import io.flowloom.security.workflow.WorkflowVersionNotFoundException;
import io.flowloom.security.workspace.AlreadyMemberException;
import io.flowloom.security.workspace.InvalidInvitationException;
import io.flowloom.security.workspace.InvitationEmailMismatchException;
import io.flowloom.security.workspace.InvitationForbiddenException;
import io.flowloom.security.workspace.SlugAlreadyTakenException;
import io.flowloom.security.workspace.UserNotFoundException;
import io.flowloom.security.workspace.WorkspaceNotFoundException;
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

  @ExceptionHandler(ExpressionValidationException.class)
  public ProblemDetail handleExpressionValidationFailure(ExpressionValidationException ex) {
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

  @ExceptionHandler(InvitationForbiddenException.class)
  public ProblemDetail handleInvitationForbidden(InvitationForbiddenException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.FORBIDDEN);
    problem.setTitle("Forbidden");
    return problem;
  }

  @ExceptionHandler(AlreadyMemberException.class)
  public ProblemDetail handleAlreadyMember(AlreadyMemberException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.CONFLICT);
    problem.setTitle("Already a member");
    return problem;
  }

  @ExceptionHandler(InvalidInvitationException.class)
  public ProblemDetail handleInvalidInvitation(InvalidInvitationException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.BAD_REQUEST);
    problem.setTitle("Invalid invitation");
    return problem;
  }

  @ExceptionHandler(InvitationEmailMismatchException.class)
  public ProblemDetail handleInvitationEmailMismatch(InvitationEmailMismatchException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.FORBIDDEN);
    problem.setTitle("Invitation is for a different email address");
    return problem;
  }

  @ExceptionHandler(InvalidRefreshTokenException.class)
  public ProblemDetail handleInvalidRefreshToken(InvalidRefreshTokenException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.BAD_REQUEST);
    problem.setTitle("Invalid refresh token");
    return problem;
  }

  @ExceptionHandler(WorkflowForbiddenException.class)
  public ProblemDetail handleWorkflowForbidden(WorkflowForbiddenException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.FORBIDDEN);
    problem.setTitle("Forbidden");
    problem.setProperty("code", "forbidden");
    return problem;
  }

  @ExceptionHandler(WorkflowNotFoundException.class)
  public ProblemDetail handleWorkflowNotFound(WorkflowNotFoundException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.NOT_FOUND);
    problem.setTitle("Workflow not found");
    problem.setProperty("code", "not_found");
    return problem;
  }

  @ExceptionHandler(WorkflowVersionNotFoundException.class)
  public ProblemDetail handleWorkflowVersionNotFound(WorkflowVersionNotFoundException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.NOT_FOUND);
    problem.setTitle("Workflow version not found");
    problem.setProperty("code", "not_found");
    return problem;
  }

  @ExceptionHandler(WorkflowRevisionConflictException.class)
  public ProblemDetail handleWorkflowRevisionConflict(WorkflowRevisionConflictException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.CONFLICT);
    problem.setTitle("Revision conflict");
    problem.setProperty("code", "revision_conflict");
    problem.setProperty("currentRevision", ex.currentRevision());
    return problem;
  }

  @ExceptionHandler(WorkflowNothingToPublishException.class)
  public ProblemDetail handleWorkflowNothingToPublish(WorkflowNothingToPublishException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.CONFLICT);
    problem.setTitle("Nothing to publish");
    problem.setProperty("code", "nothing_to_publish");
    return problem;
  }

  @ExceptionHandler(WebhookWorkflowNotPublishedException.class)
  public ProblemDetail handleWebhookWorkflowNotPublished(WebhookWorkflowNotPublishedException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.CONFLICT);
    problem.setTitle(ex.getMessage());
    problem.setProperty("code", "workflow_not_published");
    return problem;
  }

  @ExceptionHandler(WorkflowValidationException.class)
  public ProblemDetail handleWorkflowValidation(WorkflowValidationException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.BAD_REQUEST);
    problem.setTitle("Validation failed");
    problem.setDetail("One or more fields are invalid");
    problem.setProperty("errors", ex.violations());
    return problem;
  }

  @ExceptionHandler(InvalidGraphPayloadException.class)
  public ProblemDetail handleInvalidGraphPayload(InvalidGraphPayloadException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.BAD_REQUEST);
    problem.setTitle("Invalid graph");
    problem.setProperty("code", "invalid_graph");
    problem.setProperty("errors", ex.errors());
    return problem;
  }

  @ExceptionHandler(PayloadTooLargeException.class)
  public ProblemDetail handlePayloadTooLarge(PayloadTooLargeException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatusCode.valueOf(413));
    problem.setTitle("Payload too large");
    problem.setProperty("code", "payload_too_large");
    return problem;
  }

  @ExceptionHandler(RunNotFoundException.class)
  public ProblemDetail handleRunNotFound(RunNotFoundException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.NOT_FOUND);
    problem.setTitle("Run not found");
    problem.setProperty("code", "not_found");
    return problem;
  }

  @ExceptionHandler(StepNotFoundException.class)
  public ProblemDetail handleStepNotFound(StepNotFoundException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.NOT_FOUND);
    problem.setTitle("Step not found");
    problem.setProperty("code", "not_found");
    return problem;
  }

  @ExceptionHandler(TriggerStepNotTestableException.class)
  public ProblemDetail handleTriggerStepNotTestable(TriggerStepNotTestableException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatusCode.valueOf(422));
    problem.setTitle("Trigger steps cannot be tested");
    problem.setProperty("code", "trigger_not_testable");
    return problem;
  }

  @ExceptionHandler(RunInvalidWorkflowException.class)
  public ProblemDetail handleRunInvalidWorkflow(RunInvalidWorkflowException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatusCode.valueOf(422));
    problem.setTitle("Workflow is invalid");
    problem.setProperty("code", "invalid_workflow");
    problem.setProperty(
        "errors",
        ex.errors().stream()
            .map(e ->
                new GraphErrorResponse(
                    e.code().name(), e.nodeId() == null ? null : e.nodeId().value(), e.message()))
            .toList());
    return problem;
  }

  @ExceptionHandler(NoManualTriggerException.class)
  public ProblemDetail handleNoManualTrigger(NoManualTriggerException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatusCode.valueOf(422));
    problem.setTitle("No manual trigger");
    problem.setProperty("code", "no_manual_trigger");
    return problem;
  }

  @ExceptionHandler(UnsupportedNodeException.class)
  public ProblemDetail handleUnsupportedNode(UnsupportedNodeException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatusCode.valueOf(422));
    problem.setTitle("Unsupported node");
    problem.setProperty("code", "unsupported_node");
    problem.setProperty("nodeIds", ex.nodeIds().stream().map(NodeId::value).toList());
    return problem;
  }

  @ExceptionHandler(InvalidWebhookNodeException.class)
  public ProblemDetail handleInvalidWebhookNode(InvalidWebhookNodeException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatusCode.valueOf(422));
    problem.setTitle("Invalid webhook node");
    problem.setProperty("code", "invalid_node");
    return problem;
  }

  @ExceptionHandler(WebhookNotFoundException.class)
  public ProblemDetail handleWebhookNotFound(WebhookNotFoundException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.NOT_FOUND);
    problem.setTitle("Not found");
    return problem;
  }

  @ExceptionHandler(WebhookWorkflowInvalidException.class)
  public ProblemDetail handleWebhookWorkflowInvalid(WebhookWorkflowInvalidException ex) {
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatusCode.valueOf(422));
    problem.setTitle("Workflow is invalid");
    problem.setProperty("code", "workflow_invalid");
    problem.setProperty(
        "errors",
        ex.errors().stream()
            .map(e ->
                new GraphErrorResponse(
                    e.code().name(), e.nodeId() == null ? null : e.nodeId().value(), e.message()))
            .toList());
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
