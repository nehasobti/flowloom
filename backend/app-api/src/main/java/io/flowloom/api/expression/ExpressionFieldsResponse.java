package io.flowloom.api.expression;

import java.util.List;

public record ExpressionFieldsResponse(
    ExpressionFieldShapeResponse input,
    List<ExpressionStepFieldsResponse> steps,
    ExpressionFieldShapeResponse trigger) {}
