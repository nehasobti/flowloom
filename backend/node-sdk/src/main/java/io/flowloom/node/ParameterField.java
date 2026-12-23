package io.flowloom.node;

import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

/** Sealed hierarchy describing each supported parameter field kind in a {@link ParameterSchema}. */
public sealed interface ParameterField
    permits ParameterField.TextField,
        ParameterField.SelectField,
        ParameterField.KeyValueField,
        ParameterField.JsonField,
        ParameterField.DurationField,
        ParameterField.BooleanField,
        ParameterField.TypedMapField,
        ParameterField.TypedValueField {

  String key();

  String label();

  boolean required();

  VisibleWhen visibleWhen();

  boolean expressions();

  /** Field condition: applies only when another field matches one of the values. */
  record VisibleWhen(String field, List<String> values) {
    public VisibleWhen {
      requireNonBlank(field, "visibleWhen.field");
      Objects.requireNonNull(values, "visibleWhen.values");
      values = List.copyOf(values);
      if (values.isEmpty()) {
        throw new IllegalArgumentException("visibleWhen.values must not be empty");
      }
      for (String value : values) {
        requireNonBlank(value, "visibleWhen.value");
      }
    }
  }

  /** Option pair for {@link SelectField} with stored wire value and user-facing label. */
  record SelectOption(String value, String label) {
    public SelectOption {
      requireNonBlank(value, "option.value");
      requireNonBlank(label, "option.label");
    }
  }

  enum TextFormat {
    NONE,
    URL,
    FIELD_PATH
  }

  enum KeyValueType {
    STRING,
    NUMBER,
    BOOLEAN
  }

  record TextField(
      String key,
      String label,
      boolean required,
      VisibleWhen visibleWhen,
      String defaultValue,
      String placeholder,
      TextFormat format,
      boolean expressions,
      String requiredMessage,
      String invalidFormatMessage,
      String userInfoMessage)
      implements ParameterField {

    public TextField {
      requireNonBlank(key, "key");
      requireNonBlank(label, "label");
      Objects.requireNonNull(format, "format");
      if (required) {
        requireNonBlank(requiredMessage, "requiredMessage");
      }
      if (format == TextFormat.URL) {
        requireNonBlank(invalidFormatMessage, "invalidFormatMessage");
        requireNonBlank(userInfoMessage, "userInfoMessage");
      }
      if (format == TextFormat.FIELD_PATH) {
        requireNonBlank(invalidFormatMessage, "invalidFormatMessage");
      }
    }
  }

  record SelectField(
      String key,
      String label,
      boolean required,
      VisibleWhen visibleWhen,
      String defaultValue,
      List<SelectOption> options,
      boolean caseInsensitive,
      String invalidMessage)
      implements ParameterField {

    public SelectField {
      requireNonBlank(key, "key");
      requireNonBlank(label, "label");
      Objects.requireNonNull(options, "options");
      options = List.copyOf(options);
      if (options.isEmpty()) {
        throw new IllegalArgumentException("SelectField options must not be empty");
      }
      Set<String> seenValues = new HashSet<>();
      for (SelectOption option : options) {
        Objects.requireNonNull(option, "option");
        if (!seenValues.add(option.value())) {
          throw new IllegalArgumentException("Duplicate SelectField option: " + option.value());
        }
      }
      if (defaultValue != null && !seenValues.contains(defaultValue)) {
        throw new IllegalArgumentException(
            "SelectField defaultValue must be one of options: " + defaultValue);
      }
      requireNonBlank(invalidMessage, "invalidMessage");
    }

    @Override
    public boolean expressions() {
      return false;
    }
  }

  record KeyValueField(
      String key,
      String label,
      boolean required,
      VisibleWhen visibleWhen,
      Set<KeyValueType> allowedValueTypes,
      boolean expressions,
      String rowLabel,
      String addButtonLabel,
      String invalidTypeMessage,
      String emptyKeyMessage,
      String duplicateKeyMessage,
      String invalidValueMessage)
      implements ParameterField {

    public KeyValueField {
      requireNonBlank(key, "key");
      requireNonBlank(label, "label");
      Objects.requireNonNull(allowedValueTypes, "allowedValueTypes");
      if (allowedValueTypes.isEmpty()) {
        throw new IllegalArgumentException("allowedValueTypes must not be empty");
      }
      allowedValueTypes = Set.copyOf(EnumSet.copyOf(allowedValueTypes));
      requireNonBlank(rowLabel, "rowLabel");
      requireNonBlank(addButtonLabel, "addButtonLabel");
      requireNonBlank(invalidTypeMessage, "invalidTypeMessage");
      requireNonBlank(emptyKeyMessage, "emptyKeyMessage");
      requireNonBlank(duplicateKeyMessage, "duplicateKeyMessage");
      requireNonBlank(invalidValueMessage, "invalidValueMessage");
    }
  }

  record JsonField(
      String key,
      String label,
      boolean required,
      VisibleWhen visibleWhen,
      String placeholder,
      boolean expressions,
      String invalidJsonMessage,
      String hiddenValueMessage)
      implements ParameterField {

    public JsonField {
      requireNonBlank(key, "key");
      requireNonBlank(label, "label");
      requireNonBlank(invalidJsonMessage, "invalidJsonMessage");
      if (visibleWhen != null) {
        requireNonBlank(hiddenValueMessage, "hiddenValueMessage");
      }
    }
  }

  record DurationField(
      String key,
      String label,
      boolean required,
      VisibleWhen visibleWhen,
      int defaultMs,
      int minMs,
      int maxMs,
      int displayMinSeconds,
      int displayMaxSeconds,
      String invalidMessage,
      String inputErrorMessage)
      implements ParameterField {

    public DurationField {
      requireNonBlank(key, "key");
      requireNonBlank(label, "label");
      if (minMs < 1 || maxMs < minMs) {
        throw new IllegalArgumentException("DurationField requires 1 <= minMs <= maxMs");
      }
      if (defaultMs < minMs || defaultMs > maxMs) {
        throw new IllegalArgumentException("DurationField defaultMs must be within [minMs, maxMs]");
      }
      if (displayMinSeconds < 1 || displayMaxSeconds < displayMinSeconds) {
        throw new IllegalArgumentException(
            "DurationField requires 1 <= displayMinSeconds <= displayMaxSeconds");
      }
      requireNonBlank(invalidMessage, "invalidMessage");
      requireNonBlank(inputErrorMessage, "inputErrorMessage");
    }

    @Override
    public boolean expressions() {
      return false;
    }
  }

  record BooleanField(
      String key,
      String label,
      boolean required,
      VisibleWhen visibleWhen,
      boolean defaultValue,
      String invalidMessage)
      implements ParameterField {

    public BooleanField {
      requireNonBlank(key, "key");
      requireNonBlank(label, "label");
      requireNonBlank(invalidMessage, "invalidMessage");
    }

    @Override
    public boolean expressions() {
      return false;
    }
  }

  record TypedMapField(
      String key,
      String label,
      boolean required,
      VisibleWhen visibleWhen,
      boolean expressions,
      String rowLabel,
      String addButtonLabel,
      String emptyMapMessage,
      String emptyKeyMessage,
      String duplicateKeyMessage,
      String rowEmptyKeyMessage,
      String rowDuplicateKeyMessage,
      String invalidNumberMessage)
      implements ParameterField {

    public TypedMapField {
      requireNonBlank(key, "key");
      requireNonBlank(label, "label");
      requireNonBlank(rowLabel, "rowLabel");
      requireNonBlank(addButtonLabel, "addButtonLabel");
      requireNonBlank(emptyMapMessage, "emptyMapMessage");
      requireNonBlank(emptyKeyMessage, "emptyKeyMessage");
      requireNonBlank(duplicateKeyMessage, "duplicateKeyMessage");
      requireNonBlank(rowEmptyKeyMessage, "rowEmptyKeyMessage");
      requireNonBlank(rowDuplicateKeyMessage, "rowDuplicateKeyMessage");
      requireNonBlank(invalidNumberMessage, "invalidNumberMessage");
    }
  }

  record TypedValueField(
      String key,
      String label,
      String typeLabel,
      boolean required,
      VisibleWhen visibleWhen,
      VisibleWhen numberWhen,
      boolean expressions,
      String requiredMessage,
      String invalidNumberMessage)
      implements ParameterField {

    public TypedValueField {
      requireNonBlank(key, "key");
      requireNonBlank(label, "label");
      requireNonBlank(typeLabel, "typeLabel");
      if (required) {
        requireNonBlank(requiredMessage, "requiredMessage");
      }
      requireNonBlank(invalidNumberMessage, "invalidNumberMessage");
    }
  }

  private static void requireNonBlank(String value, String name) {
    Objects.requireNonNull(value, name);
    if (value.isBlank()) {
      throw new IllegalArgumentException(name + " must not be blank");
    }
  }
}
