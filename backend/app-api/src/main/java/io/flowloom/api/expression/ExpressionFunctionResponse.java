package io.flowloom.api.expression;

public record ExpressionFunctionResponse(
    String name, String signature, String description, String example) {}
