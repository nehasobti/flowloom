package io.flowloom.expression.internal;

import io.flowloom.expression.Span;
import java.util.Arrays;

/** Maps UTF-16 character offsets in the full input string to 1-based line and UTF-16 column. */
public final class LineIndex {

  private final int length;
  private final int[] lineStarts;

  public LineIndex(String input) {
    this.length = input.length();
    int lineCount = 1;
    for (int i = 0; i < length; i++) {
      char c = input.charAt(i);
      if (c == '\n') {
        lineCount++;
      } else if (c == '\r') {
        if (i + 1 < length && input.charAt(i + 1) == '\n') {
          i++;
        }
        lineCount++;
      }
    }
    int[] starts = new int[lineCount];
    starts[0] = 0;
    int idx = 1;
    for (int i = 0; i < length; i++) {
      char c = input.charAt(i);
      if (c == '\n') {
        starts[idx++] = i + 1;
      } else if (c == '\r') {
        if (i + 1 < length && input.charAt(i + 1) == '\n') {
          i++;
        }
        starts[idx++] = i + 1;
      }
    }
    this.lineStarts = starts;
  }

  public int length() {
    return length;
  }

  public Span span(int start, int end) {
    int clampedStart = Math.max(0, Math.min(start, length));
    int clampedEnd = Math.max(clampedStart, Math.min(end, length));
    int pos = Arrays.binarySearch(lineStarts, clampedStart);
    int lineIdx = pos >= 0 ? pos : (-pos - 2);
    int line = lineIdx + 1;
    int column = (clampedStart - lineStarts[lineIdx]) + 1;
    return new Span(clampedStart, clampedEnd, line, column);
  }
}
