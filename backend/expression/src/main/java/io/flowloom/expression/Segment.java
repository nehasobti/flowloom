package io.flowloom.expression;

import java.util.Objects;

public sealed interface Segment {

  Span span();

  record TextSegment(String text, Span span) implements Segment {
    public TextSegment {
      Objects.requireNonNull(text, "text must not be null");
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record ExpressionSegment(String source, Expr expr, Span span) implements Segment {
    public ExpressionSegment {
      Objects.requireNonNull(source, "source must not be null");
      Objects.requireNonNull(expr, "expr must not be null");
      Objects.requireNonNull(span, "span must not be null");
    }
  }
}
