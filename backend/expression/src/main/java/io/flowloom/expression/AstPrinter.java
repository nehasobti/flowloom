package io.flowloom.expression;

import java.util.Objects;
import java.util.stream.Collectors;

/** Prints canonical S-expression and round-trippable source forms of an {@link Expr} AST. */
public final class AstPrinter {

  private AstPrinter() {}

  public static String print(Expr expr) {
    Objects.requireNonNull(expr, "expr must not be null");
    return switch (expr) {
      case Expr.NumberLiteral n -> n.value().toPlainString();
      case Expr.StringLiteral s -> quoteString(s.value());
      case Expr.BooleanLiteral b -> Boolean.toString(b.value());
      case Expr.NullLiteral ignored -> "null";
      case Expr.ArrayLiteral a ->
          "[" + a.elements().stream().map(AstPrinter::print).collect(Collectors.joining(" ")) + "]";
      case Expr.ObjectLiteral o ->
          o.entries().isEmpty()
              ? "(object)"
              : "(object "
                  + o.entries().stream()
                      .map(e -> "(" + quoteString(e.key()) + " " + print(e.value()) + ")")
                      .collect(Collectors.joining(" "))
                  + ")";
      case Expr.RootRef r -> r.root().symbol();
      case Expr.Identifier id -> id.name();
      case Expr.Member m ->
          "(" + (m.nullSafe() ? "?." : ".") + " " + print(m.target()) + " " + m.name() + ")";
      case Expr.Index idx ->
          "("
              + (idx.nullSafe() ? "?.[]" : "[]")
              + " "
              + print(idx.target())
              + " "
              + print(idx.index())
              + ")";
      case Expr.Slice sl ->
          "("
              + (sl.nullSafe() ? "?.[:]" : "[:]")
              + " "
              + print(sl.target())
              + " "
              + (sl.from() == null ? "_" : print(sl.from()))
              + " "
              + (sl.to() == null ? "_" : print(sl.to()))
              + ")";
      case Expr.Call c ->
          c.args().isEmpty()
              ? "(call " + c.name() + ")"
              : "(call "
                  + c.name()
                  + " "
                  + c.args().stream().map(AstPrinter::print).collect(Collectors.joining(" "))
                  + ")";
      case Expr.Lambda l -> "(=> (" + String.join(" ", l.params()) + ") " + print(l.body()) + ")";
      case Expr.Unary u -> "(" + u.op().symbol() + " " + print(u.operand()) + ")";
      case Expr.Binary b ->
          "(" + b.op().symbol() + " " + print(b.left()) + " " + print(b.right()) + ")";
      case Expr.Conditional c ->
          "(? " + print(c.test()) + " " + print(c.thenBranch()) + " " + print(c.elseBranch()) + ")";
    };
  }

  /**
   * Renders an AST back to valid Flowloom expression source (parenthesized to preserve structure).
   */
  public static String printSource(Expr expr) {
    Objects.requireNonNull(expr, "expr must not be null");
    return switch (expr) {
      case Expr.NumberLiteral n -> n.value().toPlainString();
      case Expr.StringLiteral s -> quoteString(s.value());
      case Expr.BooleanLiteral b -> Boolean.toString(b.value());
      case Expr.NullLiteral ignored -> "null";
      case Expr.ArrayLiteral a ->
          "["
              + a.elements().stream().map(AstPrinter::printSource).collect(Collectors.joining(", "))
              + "]";
      case Expr.ObjectLiteral o ->
          "{"
              + o.entries().stream()
                  .map(e -> quoteString(e.key()) + ": " + printSource(e.value()))
                  .collect(Collectors.joining(", "))
              + "}";
      case Expr.RootRef r -> r.root().symbol();
      case Expr.Identifier id -> id.name();
      case Expr.Member m -> wrapIfNeeded(m.target()) + (m.nullSafe() ? "?." : ".") + m.name();
      case Expr.Index idx ->
          wrapIfNeeded(idx.target())
              + (idx.nullSafe() ? "?.[" : "[")
              + printSource(idx.index())
              + "]";
      case Expr.Slice sl ->
          wrapIfNeeded(sl.target())
              + (sl.nullSafe() ? "?.[" : "[")
              + (sl.from() == null ? "" : printSource(sl.from()))
              + ":"
              + (sl.to() == null ? "" : printSource(sl.to()))
              + "]";
      case Expr.Call c ->
          c.name()
              + "("
              + c.args().stream().map(AstPrinter::printSource).collect(Collectors.joining(", "))
              + ")";
      case Expr.Lambda l ->
          (l.params().size() == 1
                  ? l.params().getFirst()
                  : "(" + String.join(", ", l.params()) + ")")
              + " => "
              + printSource(l.body());
      case Expr.Unary u -> "(" + u.op().symbol() + wrapIfNeeded(u.operand()) + ")";
      case Expr.Binary b ->
          "(" + printSource(b.left()) + " " + b.op().symbol() + " " + printSource(b.right()) + ")";
      case Expr.Conditional c ->
          "("
              + printSource(c.test())
              + " ? "
              + printSource(c.thenBranch())
              + " : "
              + printSource(c.elseBranch())
              + ")";
    };
  }

  private static String wrapIfNeeded(Expr expr) {
    return switch (expr) {
      case Expr.Binary ignored -> "(" + printSource(expr) + ")";
      case Expr.Conditional ignored -> "(" + printSource(expr) + ")";
      case Expr.Unary ignored -> "(" + printSource(expr) + ")";
      case Expr.Lambda ignored -> "(" + printSource(expr) + ")";
      default -> printSource(expr);
    };
  }

  private static String quoteString(String s) {
    StringBuilder sb = new StringBuilder(s.length() + 2);
    sb.append('"');
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      switch (c) {
        case '"' -> sb.append("\\\"");
        case '\\' -> sb.append("\\\\");
        case '\n' -> sb.append("\\n");
        case '\r' -> sb.append("\\r");
        case '\t' -> sb.append("\\t");
        default -> {
          if (c < 0x20) {
            sb.append(String.format("\\u%04x", (int) c));
          } else {
            sb.append(c);
          }
        }
      }
    }
    sb.append('"');
    return sb.toString();
  }
}
