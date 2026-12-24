package io.flowloom.api.expression;

public record ExpressionFunctionParamResponse(
    String name, String type, boolean optional, boolean variadic) {}
