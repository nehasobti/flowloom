package io.flowloom.expression.types;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;

/** Static type lattice for Flowloom expression checking. Unknown values have type {@link Any}. */
public sealed interface Type {

  static Any any() {
    return Any.INSTANCE;
  }

  static Null nullType() {
    return Null.INSTANCE;
  }

  static Bool bool() {
    return Bool.INSTANCE;
  }

  static Num num() {
    return Num.INSTANCE;
  }

  static Str str() {
    return Str.INSTANCE;
  }

  static Arr arr(Type elementType) {
    return new Arr(elementType);
  }

  static Obj closedObj(Map<String, Type> fields) {
    return new Obj(fields, false);
  }

  static Obj openObj(Map<String, Type> fields) {
    return new Obj(fields, true);
  }

  static Obj openObj() {
    return new Obj(Map.of(), true);
  }

  /** Plain-English name for "Cannot read 'x' of ..." messages. */
  default String readOfName() {
    return switch (this) {
      case Any ignored -> "any";
      case Null ignored -> "null";
      case Bool ignored -> "true-false";
      case Num ignored -> "number";
      case Str ignored -> "text";
      case Arr ignored -> "list";
      case Obj ignored -> "object";
    };
  }

  /** Plain-English name for "expects ..., got ..." messages. */
  default String gotName() {
    return switch (this) {
      case Any ignored -> "any";
      case Null ignored -> "null";
      case Bool ignored -> "true/false";
      case Num ignored -> "a number";
      case Str ignored -> "text";
      case Arr ignored -> "a list";
      case Obj ignored -> "an object";
    };
  }

  final class Any implements Type {
    public static final Any INSTANCE = new Any();

    private Any() {}

    @Override
    public String toString() {
      return "Any";
    }
  }

  final class Null implements Type {
    public static final Null INSTANCE = new Null();

    private Null() {}

    @Override
    public String toString() {
      return "Null";
    }
  }

  final class Bool implements Type {
    public static final Bool INSTANCE = new Bool();

    private Bool() {}

    @Override
    public String toString() {
      return "Bool";
    }
  }

  final class Num implements Type {
    public static final Num INSTANCE = new Num();

    private Num() {}

    @Override
    public String toString() {
      return "Num";
    }
  }

  final class Str implements Type {
    public static final Str INSTANCE = new Str();

    private Str() {}

    @Override
    public String toString() {
      return "Str";
    }
  }

  record Arr(Type elementType) implements Type {
    public Arr {
      Objects.requireNonNull(elementType, "elementType must not be null");
    }
  }

  record Obj(Map<String, Type> fields, boolean open) implements Type {
    public Obj {
      Objects.requireNonNull(fields, "fields must not be null");
      Map<String, Type> copy = new LinkedHashMap<>(fields.size());
      for (Map.Entry<String, Type> entry : fields.entrySet()) {
        copy.put(
            Objects.requireNonNull(entry.getKey(), "field name must not be null"),
            Objects.requireNonNull(entry.getValue(), "field type must not be null"));
      }
      fields = Collections.unmodifiableMap(copy);
    }
  }
}
