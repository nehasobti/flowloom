package io.flowloom.expression;

import java.util.Optional;

public enum Root {
  JSON("$json"),
  NODE("$node"),
  TRIGGER("$trigger"),
  RUN("$run"),
  ENV("$env"),
  VARS("$vars");

  private final String symbol;

  Root(String symbol) {
    this.symbol = symbol;
  }

  public String symbol() {
    return symbol;
  }

  public static Optional<Root> fromSymbol(String symbol) {
    if (symbol == null) {
      return Optional.empty();
    }
    for (Root root : values()) {
      if (root.symbol.equals(symbol)) {
        return Optional.of(root);
      }
    }
    return Optional.empty();
  }
}
