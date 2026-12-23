package io.flowloom.node;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

class ParameterValidatorTest {

  private static final ParameterSchema ALL_KINDS_SCHEMA =
      new ParameterSchema(
          null,
          List.of(
              new ParameterField.SelectField(
                  "mode",
                  "Mode",
                  false,
                  null,
                  "READ",
                  List.of(
                      new ParameterField.SelectOption("READ", "Read"),
                      new ParameterField.SelectOption("WRITE", "Write")),
                  true,
                  "Choose a valid mode"),
              new ParameterField.TextField(
                  "url",
                  "URL",
                  true,
                  null,
                  "",
                  "https://example.com",
                  ParameterField.TextFormat.URL,
                  true,
                  "Enter a URL",
                  "Enter a valid http or https URL",
                  "URL cannot include a username or password"),
              new ParameterField.TextField(
                  "tag",
                  "Tag",
                  false,
                  null,
                  null,
                  null,
                  ParameterField.TextFormat.NONE,
                  false,
                  null,
                  null,
                  null),
              new ParameterField.KeyValueField(
                  "meta",
                  "Meta",
                  false,
                  null,
                  Set.of(ParameterField.KeyValueType.STRING, ParameterField.KeyValueType.NUMBER),
                  true,
                  "entry",
                  "+ Add entry",
                  "Meta must be key-value pairs",
                  "Every entry needs a name",
                  "Duplicate entry name",
                  "Entry values must be text or number"),
              new ParameterField.JsonField(
                  "payload",
                  "Payload",
                  false,
                  new ParameterField.VisibleWhen("mode", List.of("WRITE")),
                  "{}",
                  true,
                  "Enter valid JSON",
                  "Payload is only allowed for WRITE"),
              new ParameterField.DurationField(
                  "timeoutMs",
                  "Timeout (seconds)",
                  false,
                  null,
                  5_000,
                  1,
                  30_000,
                  1,
                  30,
                  "Timeout must be between 1 and 30 seconds",
                  "Enter a whole number from 1 to 30"),
              new ParameterField.BooleanField(
                  "retry", "Retry", false, null, true, "Must be true or false")));

  @Test
  void rejectsDuplicateFieldKeysInSchema() {
    ParameterField first =
        new ParameterField.BooleanField("flag", "Flag", false, null, true, "Invalid");
    ParameterField second =
        new ParameterField.BooleanField("flag", "Flag 2", false, null, false, "Invalid");

    assertThrows(
        IllegalArgumentException.class, () -> new ParameterSchema(null, List.of(first, second)));
  }

  @Test
  void validatesEveryFieldKindAndVisibleWhen() {
    Map<String, Object> valid = new LinkedHashMap<>();
    valid.put("mode", " write ");
    valid.put("url", "https://example.com/api");
    valid.put("meta", Map.of("k", "v", "n", 3));
    valid.put("payload", Map.of("ok", true));
    valid.put("timeoutMs", 1500);
    valid.put("retry", false);
    valid.put("extraIgnored", "yes");

    assertEquals(List.of(), ParameterValidator.validate(ALL_KINDS_SCHEMA, valid));

    Map<String, Object> invalid = new LinkedHashMap<>();
    invalid.put("mode", "BOGUS");
    invalid.put("url", "http://my_host/items");
    invalid.put("meta", Map.of("k", true));
    invalid.put("timeoutMs", "{{ 1000 }}");
    invalid.put("retry", "{{ true }}");

    List<ParameterProblem> problems = ParameterValidator.validate(ALL_KINDS_SCHEMA, invalid);
    assertEquals(
        List.of(
            new ParameterProblem("mode", "Choose a valid mode"),
            new ParameterProblem("url", "Enter a valid http or https URL"),
            new ParameterProblem("meta", "Entry values must be text or number"),
            new ParameterProblem("timeoutMs", "Timeout must be between 1 and 30 seconds"),
            new ParameterProblem("retry", "Must be true or false")),
        problems);
  }

  @Test
  void rejectsHiddenJsonFieldWhenControllingFieldUsesDefault() {
    Map<String, Object> params = Map.of("url", "https://example.com", "payload", Map.of("a", 1));
    assertEquals(
        List.of(new ParameterProblem("payload", "Payload is only allowed for WRITE")),
        ParameterValidator.validate(ALL_KINDS_SCHEMA, params));
  }

  @Test
  void skipsExpressionsOnlyWhenFieldAllowsThem() {
    Map<String, Object> params =
        Map.of(
            "mode", "{{ $json.mode }}",
            "url", "https://example.com/{{ $json.id }}",
            "timeoutMs", "{{ $json.ms }}");

    List<ParameterProblem> problems = ParameterValidator.validate(ALL_KINDS_SCHEMA, params);
    assertEquals(
        List.of(
            new ParameterProblem("mode", "Choose a valid mode"),
            new ParameterProblem("timeoutMs", "Timeout must be between 1 and 30 seconds")),
        problems);
  }

  @Test
  void javaRejectsUnderscoreHostnameInUrl() {
    List<ParameterProblem> problems =
        ParameterValidator.validate(ALL_KINDS_SCHEMA, Map.of("url", "http://my_host/items"));
    assertEquals(List.of(new ParameterProblem("url", "Enter a valid http or https URL")), problems);
  }

  @Test
  void emptySchemaHasNoProblems() {
    ParameterSchema empty = ParameterSchema.empty("No settings needed.");
    assertTrue(ParameterValidator.validate(empty, Map.of()).isEmpty());
  }

  @Test
  void validatesFieldPathTypedMapAndTypedValueWithNumberWhen() {
    ParameterSchema schema =
        new ParameterSchema(
            null,
            List.of(
                new ParameterField.TextField(
                    "path",
                    "Field",
                    true,
                    null,
                    "",
                    "e.g. a.b",
                    ParameterField.TextFormat.FIELD_PATH,
                    false,
                    "Enter a field name",
                    "Remove empty dots in the field path",
                    null),
                new ParameterField.SelectField(
                    "op",
                    "Op",
                    true,
                    null,
                    "eq",
                    List.of(
                        new ParameterField.SelectOption("eq", "equals"),
                        new ParameterField.SelectOption("gt", "greater than"),
                        new ParameterField.SelectOption("exists", "exists")),
                    false,
                    "Choose op"),
                new ParameterField.TypedValueField(
                    "val",
                    "Value",
                    "Value type",
                    true,
                    new ParameterField.VisibleWhen("op", List.of("eq", "gt")),
                    new ParameterField.VisibleWhen("op", List.of("gt")),
                    true,
                    "Enter a value",
                    "Enter a number"),
                new ParameterField.TypedMapField(
                    "values",
                    "Values",
                    true,
                    null,
                    true,
                    "value",
                    "+ Add value",
                    "Add at least one value",
                    "Every value needs a key",
                    "Keys must be unique",
                    "Enter a key",
                    "Duplicate key",
                    "Enter a number")));

    Map<String, Object> valid = new LinkedHashMap<>();
    valid.put("path", "lead.score");
    valid.put("op", "gt");
    valid.put("val", 42.5);
    Map<String, Object> valuesMap = new LinkedHashMap<>();
    valuesMap.put("a", null);
    valuesMap.put("b", List.of(1, 2));
    valid.put("values", valuesMap);
    assertEquals(List.of(), ParameterValidator.validate(schema, valid));

    Map<String, Object> invalid = new LinkedHashMap<>();
    invalid.put("path", "lead..score");
    invalid.put("op", "gt");
    invalid.put("val", "not-a-number");
    Map<String, Object> dupMap = new LinkedHashMap<>();
    dupMap.put("k", 1);
    dupMap.put(" k ", 2);
    invalid.put("values", dupMap);
    assertEquals(
        List.of(
            new ParameterProblem("path", "Remove empty dots in the field path"),
            new ParameterProblem("val", "Enter a number"),
            new ParameterProblem("values", "Keys must be unique")),
        ParameterValidator.validate(schema, invalid));
  }
}
