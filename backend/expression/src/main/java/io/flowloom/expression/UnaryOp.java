package io.flowloom.expression;

public enum UnaryOp {
  NOT("!"),
  NEGATE("-");

  private final String symbol;

  UnaryOp(String symbol) {
    this.symbol = symbol;
  }

  public String symbol() {
    return symbol;
  }
}
