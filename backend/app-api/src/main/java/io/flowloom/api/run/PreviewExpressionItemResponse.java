package io.flowloom.api.run;

public sealed interface PreviewExpressionItemResponse {

  boolean ok();

  record Ok(boolean ok, Object value) implements PreviewExpressionItemResponse {
    public static Ok of(Object value) {
      return new Ok(true, value);
    }
  }

  record Failure(boolean ok, String message) implements PreviewExpressionItemResponse {
    public static Failure of(String message) {
      return new Failure(false, message);
    }
  }
}
