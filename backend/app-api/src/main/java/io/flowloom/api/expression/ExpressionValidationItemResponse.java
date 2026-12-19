package io.flowloom.api.expression;

import java.util.List;

public record ExpressionValidationItemResponse(List<ExpressionValidationErrorResponse> errors) {}
