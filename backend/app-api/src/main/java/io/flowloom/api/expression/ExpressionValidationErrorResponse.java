package io.flowloom.api.expression;

public record ExpressionValidationErrorResponse(int start, int end, String message) {}
