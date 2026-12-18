package io.flowloom.expression;

import java.util.Objects;

/**
 * Exact UTF-16 source range within the full input string.
 *
 * @param start inclusive UTF-16 offset (0-based)
 * @param end exclusive UTF-16 offset (>= start)
 * @param line 1-based line number of {@code start}
 * @param column 1-based UTF-16 column number of {@code start}
 */
public record Span(int start, int end, int line, int column) {

  public Span {
    if (start < 0) {
      throw new IllegalArgumentException("start must be >= 0");
    }
    if (end < start) {
      throw new IllegalArgumentException("end must be >= start");
    }
    if (line < 1) {
      throw new IllegalArgumentException("line must be >= 1");
    }
    if (column < 1) {
      throw new IllegalArgumentException("column must be >= 1");
    }
  }

  public Span merge(Span other) {
    Objects.requireNonNull(other, "other must not be null");
    if (this.start <= other.start) {
      return new Span(this.start, Math.max(this.end, other.end), this.line, this.column);
    }
    return new Span(other.start, Math.max(this.end, other.end), other.line, other.column);
  }
}
