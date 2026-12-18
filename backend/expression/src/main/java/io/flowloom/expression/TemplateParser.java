package io.flowloom.expression;

import io.flowloom.expression.internal.TemplateScanner;

/** Parses a Flowloom template string containing plain text and {@code {{ expr }}} blocks. */
public final class TemplateParser {

  private TemplateParser() {}

  public static ParseResult<Template> parse(String input) {
    return TemplateScanner.parse(input);
  }
}
