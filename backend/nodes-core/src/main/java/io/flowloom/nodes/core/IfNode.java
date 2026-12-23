package io.flowloom.nodes.core;

import io.flowloom.engine.graph.NodeType;
import io.flowloom.node.NodeContext;
import io.flowloom.node.NodeDescriptor;
import io.flowloom.node.NodeExecutor;
import io.flowloom.node.NodeGroup;
import io.flowloom.node.NodeResult;
import io.flowloom.node.ParameterField;
import io.flowloom.node.ParameterSchema;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

public final class IfNode implements NodeExecutor {

  private static final String INVALID_PARAMETERS = "invalid_parameters";
  private static final String OP_EQUALS = "equals";
  private static final String OP_NOT_EQUALS = "notEquals";
  private static final String OP_GREATER_THAN = "greaterThan";
  private static final String OP_LESS_THAN = "lessThan";
  private static final String OP_EXISTS = "exists";
  private static final String OP_NOT_EXISTS = "notExists";

  private static final List<ParameterField.SelectOption> OPERATOR_OPTIONS =
      List.of(
          new ParameterField.SelectOption(OP_EQUALS, "is equal to"),
          new ParameterField.SelectOption(OP_NOT_EQUALS, "is not equal to"),
          new ParameterField.SelectOption(OP_GREATER_THAN, "is greater than"),
          new ParameterField.SelectOption(OP_LESS_THAN, "is less than"),
          new ParameterField.SelectOption(OP_EXISTS, "exists"),
          new ParameterField.SelectOption(OP_NOT_EXISTS, "does not exist"));

  private static final Set<String> VALID_OPERATORS =
      OPERATOR_OPTIONS.stream()
          .map(ParameterField.SelectOption::value)
          .collect(Collectors.toUnmodifiableSet());

  private static final List<String> VALUE_OPERATORS =
      List.of(OP_EQUALS, OP_NOT_EQUALS, OP_GREATER_THAN, OP_LESS_THAN);

  private static final List<String> NUMERIC_OPERATORS = List.of(OP_GREATER_THAN, OP_LESS_THAN);

  public static final ParameterSchema PARAMETERS =
      new ParameterSchema(
          "True goes to the top output, False to the bottom.",
          List.of(
              new ParameterField.TextField(
                  "path",
                  "Field",
                  true,
                  null,
                  "",
                  "e.g. lead.score",
                  ParameterField.TextFormat.FIELD_PATH,
                  false,
                  "Enter a field name",
                  "Remove empty dots in the field path",
                  null),
              new ParameterField.SelectField(
                  "operator",
                  "Condition",
                  true,
                  null,
                  OP_EQUALS,
                  OPERATOR_OPTIONS,
                  false,
                  "Choose a condition"),
              new ParameterField.TypedValueField(
                  "value",
                  "Value",
                  "Value type",
                  true,
                  new ParameterField.VisibleWhen("operator", VALUE_OPERATORS),
                  new ParameterField.VisibleWhen("operator", NUMERIC_OPERATORS),
                  true,
                  "Enter a value",
                  "Enter a number")));

  public static final NodeDescriptor DESCRIPTOR =
      new NodeDescriptor(
          NodeType.IF,
          1,
          "If",
          "If",
          "Branch into true or false paths by a condition",
          NodeGroup.ACTIONS,
          "if",
          PARAMETERS);

  @Override
  public NodeType type() {
    return NodeType.IF;
  }

  @Override
  public NodeResult execute(NodeContext ctx) {
    Map<String, Object> params = ctx.node().parameters();

    Object rawPath = params.get("path");
    if (!(rawPath instanceof String path) || path.isBlank()) {
      return new NodeResult.Failure(
          INVALID_PARAMETERS, "Parameter 'path' is required and must be a non-empty string", false);
    }
    String[] segments = path.split("\\.", -1);
    for (String segment : segments) {
      if (segment.isEmpty()) {
        return new NodeResult.Failure(
            INVALID_PARAMETERS, "Parameter 'path' contains an empty segment: " + path, false);
      }
    }

    Object rawOperator = params.get("operator");
    if (!(rawOperator instanceof String operator) || !VALID_OPERATORS.contains(operator)) {
      return new NodeResult.Failure(
          INVALID_PARAMETERS,
          "Parameter 'operator' must be one of: equals, notEquals, greaterThan, lessThan, exists, notExists",
          false);
    }

    boolean needsValue = !OP_EXISTS.equals(operator) && !OP_NOT_EXISTS.equals(operator);
    if (needsValue && !params.containsKey("value")) {
      return new NodeResult.Failure(
          INVALID_PARAMETERS,
          "Parameter 'value' is required for operator '" + operator + "'",
          false);
    }

    ResolvedPath resolved = resolvePath(ctx.input(), segments);
    Object expectedValue = params.get("value");

    boolean matched =
        switch (operator) {
          case OP_EXISTS -> resolved.found() && resolved.value() != null;
          case OP_NOT_EXISTS -> !resolved.found() || resolved.value() == null;
          case OP_EQUALS -> resolved.found() && jsonEquals(resolved.value(), expectedValue);
          case OP_NOT_EQUALS -> !resolved.found() || !jsonEquals(resolved.value(), expectedValue);
          case OP_GREATER_THAN ->
              resolved.found() && compareNumbers(resolved.value(), expectedValue) > 0;
          case OP_LESS_THAN ->
              resolved.found() && compareNumbers(resolved.value(), expectedValue) < 0;
          default -> false;
        };

    return new NodeResult.Success(matched ? "true" : "false", ctx.input());
  }

  private record ResolvedPath(boolean found, Object value) {}

  private static ResolvedPath resolvePath(Map<String, Object> root, String[] segments) {
    Object current = root;
    for (String segment : segments) {
      if (!(current instanceof Map<?, ?> map) || !map.containsKey(segment)) {
        return new ResolvedPath(false, null);
      }
      current = map.get(segment);
    }
    return new ResolvedPath(true, current);
  }

  private static int compareNumbers(Object left, Object right) {
    BigDecimal leftNum = toBigDecimal(left);
    BigDecimal rightNum = toBigDecimal(right);
    if (leftNum == null || rightNum == null) {
      return 0;
    }
    return leftNum.compareTo(rightNum);
  }

  private static boolean jsonEquals(Object a, Object b) {
    if (a == b) {
      return true;
    }
    if (a == null || b == null) {
      return false;
    }
    BigDecimal numA = toBigDecimal(a);
    BigDecimal numB = toBigDecimal(b);
    if (numA != null || numB != null) {
      return numA != null && numB != null && numA.compareTo(numB) == 0;
    }
    if (a instanceof List<?> listA && b instanceof List<?> listB) {
      if (listA.size() != listB.size()) {
        return false;
      }
      for (int i = 0; i < listA.size(); i++) {
        if (!jsonEquals(listA.get(i), listB.get(i))) {
          return false;
        }
      }
      return true;
    }
    if (a instanceof Map<?, ?> mapA && b instanceof Map<?, ?> mapB) {
      if (mapA.size() != mapB.size()) {
        return false;
      }
      for (Map.Entry<?, ?> entry : mapA.entrySet()) {
        if (!mapB.containsKey(entry.getKey())
            || !jsonEquals(entry.getValue(), mapB.get(entry.getKey()))) {
          return false;
        }
      }
      return true;
    }
    return Objects.equals(a, b);
  }

  private static BigDecimal toBigDecimal(Object value) {
    if (value instanceof BigDecimal bd) {
      return bd;
    }
    if (value instanceof Long l) {
      return BigDecimal.valueOf(l);
    }
    if (value instanceof Integer i) {
      return BigDecimal.valueOf(i);
    }
    if (value instanceof Short s) {
      return BigDecimal.valueOf(s);
    }
    if (value instanceof Byte b) {
      return BigDecimal.valueOf(b);
    }
    if (value instanceof Double d) {
      return Double.isFinite(d) ? BigDecimal.valueOf(d) : null;
    }
    if (value instanceof Float f) {
      return Float.isFinite(f) ? BigDecimal.valueOf(f) : null;
    }
    return null;
  }
}
