package io.flowloom.expression;

import java.math.BigDecimal;
import java.util.List;
import java.util.Objects;

public sealed interface Expr {

  Span span();

  record NumberLiteral(BigDecimal value, Span span) implements Expr {
    public NumberLiteral {
      Objects.requireNonNull(value, "value must not be null");
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record StringLiteral(String value, Span span) implements Expr {
    public StringLiteral {
      Objects.requireNonNull(value, "value must not be null");
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record BooleanLiteral(boolean value, Span span) implements Expr {
    public BooleanLiteral {
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record NullLiteral(Span span) implements Expr {
    public NullLiteral {
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record ArrayLiteral(List<Expr> elements, Span span) implements Expr {
    public ArrayLiteral {
      elements = List.copyOf(Objects.requireNonNull(elements, "elements must not be null"));
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record ObjectLiteral(List<Entry> entries, Span span) implements Expr {
    public ObjectLiteral {
      entries = List.copyOf(Objects.requireNonNull(entries, "entries must not be null"));
      Objects.requireNonNull(span, "span must not be null");
    }

    public record Entry(String key, Expr value, Span span) {
      public Entry {
        Objects.requireNonNull(key, "key must not be null");
        Objects.requireNonNull(value, "value must not be null");
        Objects.requireNonNull(span, "span must not be null");
      }
    }
  }

  record RootRef(Root root, Span span) implements Expr {
    public RootRef {
      Objects.requireNonNull(root, "root must not be null");
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record Identifier(String name, Span span) implements Expr {
    public Identifier {
      Objects.requireNonNull(name, "name must not be null");
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record Member(Expr target, String name, boolean nullSafe, Span span) implements Expr {
    public Member {
      Objects.requireNonNull(target, "target must not be null");
      Objects.requireNonNull(name, "name must not be null");
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record Index(Expr target, Expr index, boolean nullSafe, Span span) implements Expr {
    public Index {
      Objects.requireNonNull(target, "target must not be null");
      Objects.requireNonNull(index, "index must not be null");
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record Slice(Expr target, Expr from, Expr to, boolean nullSafe, Span span) implements Expr {
    public Slice {
      Objects.requireNonNull(target, "target must not be null");
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record Call(String name, List<Expr> args, Span span) implements Expr {
    public Call {
      Objects.requireNonNull(name, "name must not be null");
      args = List.copyOf(Objects.requireNonNull(args, "args must not be null"));
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record Lambda(List<String> params, Expr body, Span span) implements Expr {
    public Lambda {
      params = List.copyOf(Objects.requireNonNull(params, "params must not be null"));
      Objects.requireNonNull(body, "body must not be null");
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record Unary(UnaryOp op, Expr operand, Span span) implements Expr {
    public Unary {
      Objects.requireNonNull(op, "op must not be null");
      Objects.requireNonNull(operand, "operand must not be null");
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record Binary(BinaryOp op, Expr left, Expr right, Span span) implements Expr {
    public Binary {
      Objects.requireNonNull(op, "op must not be null");
      Objects.requireNonNull(left, "left must not be null");
      Objects.requireNonNull(right, "right must not be null");
      Objects.requireNonNull(span, "span must not be null");
    }
  }

  record Conditional(Expr test, Expr thenBranch, Expr elseBranch, Span span) implements Expr {
    public Conditional {
      Objects.requireNonNull(test, "test must not be null");
      Objects.requireNonNull(thenBranch, "thenBranch must not be null");
      Objects.requireNonNull(elseBranch, "elseBranch must not be null");
      Objects.requireNonNull(span, "span must not be null");
    }
  }
}
