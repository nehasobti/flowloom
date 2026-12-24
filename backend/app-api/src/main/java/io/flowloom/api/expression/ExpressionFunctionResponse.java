package io.flowloom.api.expression;

import java.util.List;

public record ExpressionFunctionResponse(
    String name,
    String signature,
    String description,
    String example,
    List<ExpressionFunctionParamResponse> params) {}
