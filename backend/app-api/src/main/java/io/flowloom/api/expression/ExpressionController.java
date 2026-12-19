package io.flowloom.api.expression;

import io.flowloom.expression.ParseResult;
import io.flowloom.expression.Template;
import io.flowloom.expression.TemplateParser;
import io.flowloom.security.identity.FieldViolation;
import java.util.ArrayList;
import java.util.List;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/expressions")
public class ExpressionController {

  public static final int MAX_TEXTS = 50;
  public static final int MAX_TEXT_LENGTH = 10_000;

  @PostMapping(
      value = "/validate",
      consumes = MediaType.APPLICATION_JSON_VALUE,
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ValidateExpressionsResponse validate(@RequestBody ValidateExpressionsRequest request) {
    if (request == null || request.texts() == null) {
      throw new ExpressionValidationException(
          List.of(new FieldViolation("texts", "required", "texts is required")));
    }

    List<String> texts = request.texts();
    if (texts.size() > MAX_TEXTS) {
      throw new ExpressionValidationException(
          List.of(
              new FieldViolation(
                  "texts",
                  "too_many_texts",
                  "At most " + MAX_TEXTS + " texts may be validated per request")));
    }

    List<FieldViolation> violations = new ArrayList<>();
    for (int i = 0; i < texts.size(); i++) {
      String text = texts.get(i);
      if (text == null) {
        violations.add(
            new FieldViolation("texts[" + i + "]", "invalid_text", "Each text must be a string"));
      } else if (text.length() > MAX_TEXT_LENGTH) {
        violations.add(
            new FieldViolation(
                "texts[" + i + "]",
                "text_too_long",
                "Each text must be at most " + MAX_TEXT_LENGTH + " characters"));
      }
    }
    if (!violations.isEmpty()) {
      throw new ExpressionValidationException(violations);
    }

    List<ExpressionValidationItemResponse> results = new ArrayList<>(texts.size());
    for (String text : texts) {
      if (!text.contains("{{")) {
        results.add(new ExpressionValidationItemResponse(List.of()));
        continue;
      }
      ParseResult<Template> parsed = TemplateParser.parse(text);
      if (parsed.isOk()) {
        results.add(new ExpressionValidationItemResponse(List.of()));
      } else {
        List<ExpressionValidationErrorResponse> errors =
            parsed.errors().stream()
                .map(err ->
                    new ExpressionValidationErrorResponse(
                        err.span().start(), err.span().end(), err.message()))
                .toList();
        results.add(new ExpressionValidationItemResponse(errors));
      }
    }
    return new ValidateExpressionsResponse(results);
  }
}
