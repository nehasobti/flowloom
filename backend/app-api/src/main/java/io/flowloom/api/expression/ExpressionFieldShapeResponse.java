package io.flowloom.api.expression;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

public record ExpressionFieldShapeResponse(
    String type,
    @JsonInclude(JsonInclude.Include.NON_NULL) Boolean open,
    @JsonInclude(JsonInclude.Include.NON_NULL) List<ExpressionFieldEntryResponse> fields) {}
