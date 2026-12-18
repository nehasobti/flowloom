package io.flowloom.expression;

import java.util.List;
import java.util.Objects;

public record Template(List<Segment> segments) {

  public Template {
    segments = List.copyOf(Objects.requireNonNull(segments, "segments must not be null"));
  }

  /**
   * Returns true when the template consists of a single {@code {{ expr }}} with only optional
   * whitespace around it.
   */
  public boolean isSingleExpression() {
    int exprCount = 0;
    for (Segment segment : segments) {
      switch (segment) {
        case Segment.ExpressionSegment ignored -> exprCount++;
        case Segment.TextSegment(String text, Span ignoredSpan) -> {
          if (!text.isBlank()) {
            return false;
          }
        }
      }
    }
    return exprCount == 1;
  }
}
