package io.flowloom.expression.internal;

import io.flowloom.expression.BinaryOp;
import io.flowloom.expression.Expr;
import io.flowloom.expression.ExpressionError;
import io.flowloom.expression.ExpressionErrorCode;
import io.flowloom.expression.ParseResult;
import io.flowloom.expression.Root;
import io.flowloom.expression.Span;
import io.flowloom.expression.UnaryOp;
import io.flowloom.expression.internal.grammar.FlowloomExpressionBaseVisitor;
import io.flowloom.expression.internal.grammar.FlowloomExpressionLexer;
import io.flowloom.expression.internal.grammar.FlowloomExpressionParser;
import java.math.BigDecimal;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.function.IntFunction;
import org.antlr.v4.runtime.BaseErrorListener;
import org.antlr.v4.runtime.CharStreams;
import org.antlr.v4.runtime.CommonTokenStream;
import org.antlr.v4.runtime.ParserRuleContext;
import org.antlr.v4.runtime.RecognitionException;
import org.antlr.v4.runtime.Recognizer;
import org.antlr.v4.runtime.Token;
import org.antlr.v4.runtime.tree.TerminalNode;

/** Parses a single expression slice with ANTLR 4 and builds the typed Flowloom AST. */
public final class AntlrExpressionEngine {

  private AntlrExpressionEngine() {}

  public static ParseResult<Expr> parse(String exprText, int baseOffset, LineIndex lineIndex) {
    if (exprText.length() > ExpressionLimits.MAX_EXPRESSION_LENGTH) {
      return ParseResult.failure(
          List.of(
              new ExpressionError(
                  ExpressionErrorCode.TOO_LONG,
                  "Expression exceeds maximum length of "
                      + ExpressionLimits.MAX_EXPRESSION_LENGTH
                      + " characters",
                  lineIndex.span(
                      baseOffset + ExpressionLimits.MAX_EXPRESSION_LENGTH,
                      baseOffset + exprText.length()))));
    }

    if (exprText.isBlank()) {
      return ParseResult.failure(
          List.of(
              new ExpressionError(
                  ExpressionErrorCode.EMPTY_EXPRESSION,
                  "Expression cannot be empty",
                  lineIndex.span(baseOffset, baseOffset + exprText.length()))));
    }

    Optional<ExpressionError> nestingError =
        ExpressionLimits.checkBracketNesting(exprText, baseOffset, lineIndex);
    if (nestingError.isPresent()) {
      return ParseResult.failure(List.of(nestingError.get()));
    }

    int[] cpToUtf16 = buildCodePointToUtf16Map(exprText, baseOffset);
    List<ExpressionError> errors = new ArrayList<>();

    try {
      FlowloomExpressionLexer lexer = new FlowloomExpressionLexer(CharStreams.fromString(exprText));
      lexer.removeErrorListeners();

      CommonTokenStream tokens = new CommonTokenStream(lexer);
      tokens.fill();

      // Check for unterminated strings up front so partial parses report UNTERMINATED_STRING
      // cleanly instead of cascading syntax errors.
      for (Token tok : tokens.getTokens()) {
        if (tok.getType() == FlowloomExpressionLexer.UNTERMINATED_STRING) {
          errors.add(
              new ExpressionError(
                  ExpressionErrorCode.UNTERMINATED_STRING,
                  "Unterminated string literal",
                  tokenSpan(tok, cpToUtf16, lineIndex)));
        }
      }
      if (!errors.isEmpty()) {
        return ParseResult.failure(errors);
      }

      FlowloomExpressionParser parser = new FlowloomExpressionParser(tokens);
      parser.removeErrorListeners();
      parser.addErrorListener(new FriendlyErrorListener(cpToUtf16, lineIndex, errors));

      FlowloomExpressionParser.ParseContext parseCtx = parser.parse();
      if (!errors.isEmpty()) {
        return ParseResult.failure(errors);
      }

      AstBuilder builder = new AstBuilder(cpToUtf16, lineIndex, errors);
      Expr ast = builder.visit(parseCtx.expr());
      if (!errors.isEmpty() || ast == null) {
        if (errors.isEmpty()) {
          errors.add(
              new ExpressionError(
                  ExpressionErrorCode.SYNTAX_ERROR,
                  "Invalid expression",
                  lineIndex.span(baseOffset, baseOffset + exprText.length())));
        }
        return ParseResult.failure(errors);
      }
      return ParseResult.ok(ast);
    } catch (DepthExceededException e) {
      return ParseResult.failure(errors);
    } catch (StackOverflowError e) {
      errors.add(
          new ExpressionError(
              ExpressionErrorCode.TOO_DEEP,
              "Expression exceeds maximum depth of " + ExpressionLimits.MAX_AST_DEPTH,
              lineIndex.span(baseOffset, baseOffset + exprText.length())));
      return ParseResult.failure(errors);
    }
  }

  private static int[] buildCodePointToUtf16Map(String text, int baseOffset) {
    int cpCount = text.codePointCount(0, text.length());
    int[] map = new int[cpCount + 1];
    int utf16 = 0;
    for (int cp = 0; cp < cpCount; cp++) {
      map[cp] = baseOffset + utf16;
      utf16 += Character.charCount(text.codePointAt(utf16));
    }
    map[cpCount] = baseOffset + text.length();
    return map;
  }

  private static int toUtf16(int cpIndex, int[] cpToUtf16) {
    if (cpIndex < 0) {
      return cpToUtf16[0];
    }
    if (cpIndex >= cpToUtf16.length) {
      return cpToUtf16[cpToUtf16.length - 1];
    }
    return cpToUtf16[cpIndex];
  }

  private static Span tokenSpan(Token token, int[] cpToUtf16, LineIndex lineIndex) {
    if (token == null || token.getType() == Token.EOF) {
      int end = cpToUtf16[cpToUtf16.length - 1];
      return lineIndex.span(end, end);
    }
    int start = toUtf16(token.getStartIndex(), cpToUtf16);
    int end = toUtf16(token.getStopIndex() + 1, cpToUtf16);
    return lineIndex.span(start, end);
  }

  private static Span ctxSpan(ParserRuleContext ctx, int[] cpToUtf16, LineIndex lineIndex) {
    Token startTok = ctx.getStart();
    Token stopTok = ctx.getStop();
    if (startTok == null) {
      int end = cpToUtf16[cpToUtf16.length - 1];
      return lineIndex.span(end, end);
    }
    int start = toUtf16(startTok.getStartIndex(), cpToUtf16);
    int end =
        stopTok == null || stopTok.getStopIndex() < startTok.getStartIndex()
            ? toUtf16(startTok.getStopIndex() + 1, cpToUtf16)
            : toUtf16(stopTok.getStopIndex() + 1, cpToUtf16);
    return lineIndex.span(start, end);
  }

  private static final class FriendlyErrorListener extends BaseErrorListener {

    private final int[] cpToUtf16;
    private final LineIndex lineIndex;
    private final List<ExpressionError> errors;

    private FriendlyErrorListener(
        int[] cpToUtf16, LineIndex lineIndex, List<ExpressionError> errors) {
      this.cpToUtf16 = cpToUtf16;
      this.lineIndex = lineIndex;
      this.errors = errors;
    }

    @Override
    public void syntaxError(
        Recognizer<?, ?> recognizer,
        Object offendingSymbol,
        int line,
        int charPositionInLine,
        String msg,
        RecognitionException e) {
      if (errors.size() >= ParseResult.MAX_ERRORS) {
        return;
      }
      if (offendingSymbol instanceof Token token) {
        Span span = tokenSpan(token, cpToUtf16, lineIndex);
        if (token.getType() == Token.EOF) {
          errors.add(
              new ExpressionError(
                  ExpressionErrorCode.SYNTAX_ERROR, "Unexpected end of expression", span));
        } else {
          String text = token.getText();
          if (text == null || text.isEmpty()) {
            errors.add(
                new ExpressionError(ExpressionErrorCode.SYNTAX_ERROR, "Unexpected syntax", span));
          } else {
            String display = text.length() > 24 ? text.substring(0, 24) + "..." : text;
            errors.add(
                new ExpressionError(
                    ExpressionErrorCode.SYNTAX_ERROR, "Unexpected '" + display + "'", span));
          }
        }
      } else {
        int end = cpToUtf16[cpToUtf16.length - 1];
        errors.add(
            new ExpressionError(
                ExpressionErrorCode.SYNTAX_ERROR, "Unexpected syntax", lineIndex.span(end, end)));
      }
    }
  }

  private static final class DepthExceededException extends RuntimeException {
    private static final long serialVersionUID = 1L;
  }

  private static final class AstBuilder extends FlowloomExpressionBaseVisitor<Expr> {

    private static final int MAX_SIGNIFICANT_DIGITS = 34;
    private static final long MAX_EXPONENT = 308L;
    private static final long MIN_EXPONENT = -308L;
    private static final BigDecimal MAX_NUMBER = new BigDecimal("1e308");

    private final int[] cpToUtf16;
    private final LineIndex lineIndex;
    private final List<ExpressionError> errors;
    private final Deque<Set<String>> lambdaScopes = new ArrayDeque<>();
    private boolean allowLambdaHere = false;
    private int astDepth = 0;

    private AstBuilder(int[] cpToUtf16, LineIndex lineIndex, List<ExpressionError> errors) {
      this.cpToUtf16 = cpToUtf16;
      this.lineIndex = lineIndex;
      this.errors = errors;
    }

    private void checkDepth(int projectedDepth, Span span) {
      if (projectedDepth > ExpressionLimits.MAX_AST_DEPTH) {
        errors.add(
            new ExpressionError(
                ExpressionErrorCode.TOO_DEEP,
                "Expression exceeds maximum depth of " + ExpressionLimits.MAX_AST_DEPTH,
                span));
        throw new DepthExceededException();
      }
    }

    private Expr visitChild(ParserRuleContext ctx, boolean lambdaAllowed) {
      boolean prevAllowed = this.allowLambdaHere;
      this.allowLambdaHere = lambdaAllowed;
      try {
        return visit(ctx);
      } finally {
        this.allowLambdaHere = prevAllowed;
      }
    }

    private Expr visitAtDepth(
        ParserRuleContext ctx, int addedDepth, boolean lambdaAllowed, Span span) {
      checkDepth(astDepth + addedDepth, span);
      astDepth += addedDepth;
      try {
        return visitChild(ctx, lambdaAllowed);
      } finally {
        astDepth -= addedDepth;
      }
    }

    @Override
    public Expr visitExpr(FlowloomExpressionParser.ExprContext ctx) {
      if (ctx.lambdaExpr() != null) {
        return visit(ctx.lambdaExpr());
      }
      boolean prevAllowed = this.allowLambdaHere;
      this.allowLambdaHere = false;
      try {
        return visit(ctx.ternaryExpr());
      } finally {
        this.allowLambdaHere = prevAllowed;
      }
    }

    @Override
    public Expr visitSingleParamLambda(FlowloomExpressionParser.SingleParamLambdaContext ctx) {
      return buildLambda(List.of(ctx.IDENT().getText()), ctx.expr(), ctx);
    }

    @Override
    public Expr visitMultiParamLambda(FlowloomExpressionParser.MultiParamLambdaContext ctx) {
      List<String> params = ctx.paramList().IDENT().stream().map(TerminalNode::getText).toList();
      return buildLambda(params, ctx.expr(), ctx);
    }

    private Expr buildLambda(
        List<String> params,
        FlowloomExpressionParser.ExprContext bodyCtx,
        ParserRuleContext lambdaCtx) {
      Span span = ctxSpan(lambdaCtx, cpToUtf16, lineIndex);
      if (!allowLambdaHere) {
        errors.add(
            new ExpressionError(
                ExpressionErrorCode.LAMBDA_NOT_ALLOWED,
                "Lambda expressions are only allowed as direct function arguments",
                span));
      }
      lambdaScopes.push(new HashSet<>(params));
      try {
        Expr body = visitAtDepth(bodyCtx, 1, false, span);
        return new Expr.Lambda(params, body, span);
      } finally {
        lambdaScopes.pop();
      }
    }

    @Override
    public Expr visitTernaryExpr(FlowloomExpressionParser.TernaryExprContext ctx) {
      if (ctx.QUESTION() == null) {
        return visitChild(ctx.coalesceExpr(), false);
      }
      Span span = ctxSpan(ctx, cpToUtf16, lineIndex);
      Expr test = visitAtDepth(ctx.coalesceExpr(), 1, false, span);
      Expr thenBranch = visitAtDepth(ctx.expr(), 1, false, span);
      Expr elseBranch = visitAtDepth(ctx.ternaryExpr(), 1, false, span);
      return new Expr.Conditional(test, thenBranch, elseBranch, span);
    }

    @Override
    public Expr visitCoalesceExpr(FlowloomExpressionParser.CoalesceExprContext ctx) {
      List<FlowloomExpressionParser.OrExprContext> parts = ctx.orExpr();
      if (parts.size() == 1) {
        return visitChild(parts.getFirst(), false);
      }
      int ops = parts.size() - 1;
      checkChainDepth(ops, i -> ctxSpan(parts.get(i), cpToUtf16, lineIndex));
      Expr acc =
          visitAtDepth(
              parts.getFirst(), ops, false, ctxSpan(parts.getFirst(), cpToUtf16, lineIndex));
      for (int i = 1; i < parts.size(); i++) {
        Expr right =
            visitAtDepth(
                parts.get(i), ops - i + 1, false, ctxSpan(parts.get(i), cpToUtf16, lineIndex));
        acc = new Expr.Binary(BinaryOp.COALESCE, acc, right, acc.span().merge(right.span()));
      }
      return acc;
    }

    @Override
    public Expr visitOrExpr(FlowloomExpressionParser.OrExprContext ctx) {
      List<FlowloomExpressionParser.AndExprContext> parts = ctx.andExpr();
      if (parts.size() == 1) {
        return visitChild(parts.getFirst(), false);
      }
      int ops = parts.size() - 1;
      checkChainDepth(ops, i -> ctxSpan(parts.get(i), cpToUtf16, lineIndex));
      Expr acc =
          visitAtDepth(
              parts.getFirst(), ops, false, ctxSpan(parts.getFirst(), cpToUtf16, lineIndex));
      for (int i = 1; i < parts.size(); i++) {
        Expr right =
            visitAtDepth(
                parts.get(i), ops - i + 1, false, ctxSpan(parts.get(i), cpToUtf16, lineIndex));
        acc = new Expr.Binary(BinaryOp.OR, acc, right, acc.span().merge(right.span()));
      }
      return acc;
    }

    @Override
    public Expr visitAndExpr(FlowloomExpressionParser.AndExprContext ctx) {
      List<FlowloomExpressionParser.EqualityExprContext> parts = ctx.equalityExpr();
      if (parts.size() == 1) {
        return visitChild(parts.getFirst(), false);
      }
      int ops = parts.size() - 1;
      checkChainDepth(ops, i -> ctxSpan(parts.get(i), cpToUtf16, lineIndex));
      Expr acc =
          visitAtDepth(
              parts.getFirst(), ops, false, ctxSpan(parts.getFirst(), cpToUtf16, lineIndex));
      for (int i = 1; i < parts.size(); i++) {
        Expr right =
            visitAtDepth(
                parts.get(i), ops - i + 1, false, ctxSpan(parts.get(i), cpToUtf16, lineIndex));
        acc = new Expr.Binary(BinaryOp.AND, acc, right, acc.span().merge(right.span()));
      }
      return acc;
    }

    @Override
    public Expr visitEqualityExpr(FlowloomExpressionParser.EqualityExprContext ctx) {
      List<FlowloomExpressionParser.RelationalExprContext> parts = ctx.relationalExpr();
      if (parts.size() == 1) {
        return visitChild(parts.getFirst(), false);
      }
      int ops = parts.size() - 1;
      checkChainDepth(ops, i -> ctxSpan(parts.get(i), cpToUtf16, lineIndex));
      Expr acc =
          visitAtDepth(
              parts.getFirst(), ops, false, ctxSpan(parts.getFirst(), cpToUtf16, lineIndex));
      for (int i = 1; i < parts.size(); i++) {
        Token opTok = ((TerminalNode) ctx.getChild(2 * i - 1)).getSymbol();
        BinaryOp op = opTok.getType() == FlowloomExpressionLexer.EQ_EQ ? BinaryOp.EQ : BinaryOp.NEQ;
        Expr right =
            visitAtDepth(
                parts.get(i), ops - i + 1, false, ctxSpan(parts.get(i), cpToUtf16, lineIndex));
        acc = new Expr.Binary(op, acc, right, acc.span().merge(right.span()));
      }
      return acc;
    }

    @Override
    public Expr visitRelationalExpr(FlowloomExpressionParser.RelationalExprContext ctx) {
      List<FlowloomExpressionParser.AdditiveExprContext> parts = ctx.additiveExpr();
      if (parts.size() == 1) {
        return visitChild(parts.getFirst(), false);
      }
      int ops = parts.size() - 1;
      checkChainDepth(ops, i -> ctxSpan(parts.get(i), cpToUtf16, lineIndex));
      Expr acc =
          visitAtDepth(
              parts.getFirst(), ops, false, ctxSpan(parts.getFirst(), cpToUtf16, lineIndex));
      for (int i = 1; i < parts.size(); i++) {
        Token opTok = ((TerminalNode) ctx.getChild(2 * i - 1)).getSymbol();
        BinaryOp op =
            switch (opTok.getType()) {
              case FlowloomExpressionLexer.LT -> BinaryOp.LT;
              case FlowloomExpressionLexer.LT_EQ -> BinaryOp.LTE;
              case FlowloomExpressionLexer.GT -> BinaryOp.GT;
              default -> BinaryOp.GTE;
            };
        Expr right =
            visitAtDepth(
                parts.get(i), ops - i + 1, false, ctxSpan(parts.get(i), cpToUtf16, lineIndex));
        acc = new Expr.Binary(op, acc, right, acc.span().merge(right.span()));
      }
      return acc;
    }

    @Override
    public Expr visitAdditiveExpr(FlowloomExpressionParser.AdditiveExprContext ctx) {
      List<FlowloomExpressionParser.MultiplicativeExprContext> parts = ctx.multiplicativeExpr();
      if (parts.size() == 1) {
        return visitChild(parts.getFirst(), false);
      }
      int ops = parts.size() - 1;
      checkChainDepth(ops, i -> ctxSpan(parts.get(i), cpToUtf16, lineIndex));
      Expr acc =
          visitAtDepth(
              parts.getFirst(), ops, false, ctxSpan(parts.getFirst(), cpToUtf16, lineIndex));
      for (int i = 1; i < parts.size(); i++) {
        Token opTok = ((TerminalNode) ctx.getChild(2 * i - 1)).getSymbol();
        BinaryOp op = opTok.getType() == FlowloomExpressionLexer.PLUS ? BinaryOp.ADD : BinaryOp.SUB;
        Expr right =
            visitAtDepth(
                parts.get(i), ops - i + 1, false, ctxSpan(parts.get(i), cpToUtf16, lineIndex));
        acc = new Expr.Binary(op, acc, right, acc.span().merge(right.span()));
      }
      return acc;
    }

    @Override
    public Expr visitMultiplicativeExpr(FlowloomExpressionParser.MultiplicativeExprContext ctx) {
      List<FlowloomExpressionParser.UnaryExprContext> parts = ctx.unaryExpr();
      if (parts.size() == 1) {
        return visitChild(parts.getFirst(), false);
      }
      int ops = parts.size() - 1;
      checkChainDepth(ops, i -> ctxSpan(parts.get(i), cpToUtf16, lineIndex));
      Expr acc =
          visitAtDepth(
              parts.getFirst(), ops, false, ctxSpan(parts.getFirst(), cpToUtf16, lineIndex));
      for (int i = 1; i < parts.size(); i++) {
        Token opTok = ((TerminalNode) ctx.getChild(2 * i - 1)).getSymbol();
        BinaryOp op =
            switch (opTok.getType()) {
              case FlowloomExpressionLexer.STAR -> BinaryOp.MUL;
              case FlowloomExpressionLexer.SLASH -> BinaryOp.DIV;
              default -> BinaryOp.MOD;
            };
        Expr right =
            visitAtDepth(
                parts.get(i), ops - i + 1, false, ctxSpan(parts.get(i), cpToUtf16, lineIndex));
        acc = new Expr.Binary(op, acc, right, acc.span().merge(right.span()));
      }
      return acc;
    }

    private void checkChainDepth(int opCount, IntFunction<Span> partSpan) {
      if (astDepth + opCount > ExpressionLimits.MAX_AST_DEPTH) {
        int overflowIdx = Math.max(1, ExpressionLimits.MAX_AST_DEPTH - astDepth + 1);
        checkDepth(astDepth + opCount, partSpan.apply(Math.min(overflowIdx, opCount)));
      }
    }

    @Override
    public Expr visitPrefixUnary(FlowloomExpressionParser.PrefixUnaryContext ctx) {
      Span span = ctxSpan(ctx, cpToUtf16, lineIndex);
      UnaryOp op = ctx.BANG() != null ? UnaryOp.NOT : UnaryOp.NEGATE;
      Expr operand = visitAtDepth(ctx.unaryExpr(), 1, false, span);
      return new Expr.Unary(op, operand, span);
    }

    @Override
    public Expr visitPostfixPassthrough(FlowloomExpressionParser.PostfixPassthroughContext ctx) {
      return visit(ctx.postfixExpr());
    }

    @Override
    public Expr visitPostfixExpr(FlowloomExpressionParser.PostfixExprContext ctx) {
      List<FlowloomExpressionParser.PostfixOpContext> ops = ctx.postfixOp();
      if (ops.isEmpty()) {
        return visitChild(ctx.primaryExpr(), false);
      }
      int opCount = ops.size();
      if (astDepth + opCount > ExpressionLimits.MAX_AST_DEPTH) {
        int overflowIdx = Math.max(0, ExpressionLimits.MAX_AST_DEPTH - astDepth);
        checkDepth(
            astDepth + opCount,
            ctxSpan(ops.get(Math.min(overflowIdx, opCount - 1)), cpToUtf16, lineIndex));
      }
      Expr acc =
          visitAtDepth(
              ctx.primaryExpr(), opCount, false, ctxSpan(ctx.primaryExpr(), cpToUtf16, lineIndex));
      for (int i = 0; i < opCount; i++) {
        FlowloomExpressionParser.PostfixOpContext opCtx = ops.get(i);
        Span opSpan = ctxSpan(opCtx, cpToUtf16, lineIndex);
        Span combined = acc.span().merge(opSpan);
        int wrapperDepth = opCount - i;

        if (opCtx instanceof FlowloomExpressionParser.MemberAccessContext m) {
          acc = new Expr.Member(acc, m.propertyName().getText(), false, combined);
        } else if (opCtx instanceof FlowloomExpressionParser.NullSafeMemberAccessContext m) {
          acc = new Expr.Member(acc, m.propertyName().getText(), true, combined);
        } else if (opCtx instanceof FlowloomExpressionParser.IndexOrSliceAccessContext idx) {
          acc = buildIndexOrSlice(acc, idx.indexOrSlice(), false, combined, wrapperDepth);
        } else if (opCtx
            instanceof FlowloomExpressionParser.NullSafeIndexOrSliceAccessContext idx) {
          acc = buildIndexOrSlice(acc, idx.indexOrSlice(), true, combined, wrapperDepth);
        }
      }
      return acc;
    }

    private Expr buildIndexOrSlice(
        Expr target,
        FlowloomExpressionParser.IndexOrSliceContext argCtx,
        boolean nullSafe,
        Span combinedSpan,
        int wrapperDepth) {
      if (argCtx instanceof FlowloomExpressionParser.IndexArgContext idx) {
        Expr index = visitAtDepth(idx.expr(), wrapperDepth, false, combinedSpan);
        return new Expr.Index(target, index, nullSafe, combinedSpan);
      }
      FlowloomExpressionParser.SliceArgContext sl =
          (FlowloomExpressionParser.SliceArgContext) argCtx;
      Expr from = sl.from == null ? null : visitAtDepth(sl.from, wrapperDepth, false, combinedSpan);
      Expr to = sl.to == null ? null : visitAtDepth(sl.to, wrapperDepth, false, combinedSpan);
      return new Expr.Slice(target, from, to, nullSafe, combinedSpan);
    }

    @Override
    public Expr visitNumberLit(FlowloomExpressionParser.NumberLitContext ctx) {
      Span span = ctxSpan(ctx, cpToUtf16, lineIndex);
      String text = ctx.NUMBER().getText();
      return parseBoundedNumber(text, span);
    }

    private Expr parseBoundedNumber(String text, Span span) {
      int expPos = text.indexOf('e');
      if (expPos < 0) {
        expPos = text.indexOf('E');
      }
      String mantissa = expPos >= 0 ? text.substring(0, expPos) : text;
      String expPart = expPos >= 0 ? text.substring(expPos + 1) : null;

      int dotPos = mantissa.indexOf('.');
      String intPart = dotPos >= 0 ? mantissa.substring(0, dotPos) : mantissa;
      String fracPart = dotPos >= 0 ? mantissa.substring(dotPos + 1) : "";
      String allDigits = intPart + fracPart;

      int firstNonZero = -1;
      for (int i = 0; i < allDigits.length(); i++) {
        if (allDigits.charAt(i) != '0') {
          firstNonZero = i;
          break;
        }
      }
      if (firstNonZero < 0) {
        return new Expr.NumberLiteral(BigDecimal.ZERO, span);
      }

      int sigDigits = allDigits.length() - firstNonZero;
      if (sigDigits > MAX_SIGNIFICANT_DIGITS) {
        errors.add(
            new ExpressionError(
                ExpressionErrorCode.INVALID_NUMBER, "Number has too many digits", span));
        return new Expr.NumberLiteral(BigDecimal.ZERO, span);
      }

      long mantissaExp = (long) (intPart.length() - 1) - firstNonZero;
      long expVal = 0L;
      if (expPart != null) {
        boolean neg = false;
        int start = 0;
        if (!expPart.isEmpty() && (expPart.charAt(0) == '+' || expPart.charAt(0) == '-')) {
          neg = expPart.charAt(0) == '-';
          start = 1;
        }
        while (start < expPart.length() && expPart.charAt(start) == '0') {
          start++;
        }
        int remaining = expPart.length() - start;
        if (remaining > 10) {
          errors.add(
              new ExpressionError(
                  ExpressionErrorCode.INVALID_NUMBER,
                  neg ? "Number is too small" : "Number is too large",
                  span));
          return new Expr.NumberLiteral(BigDecimal.ZERO, span);
        }
        if (remaining > 0) {
          long mag = Long.parseLong(expPart.substring(start));
          expVal = neg ? -mag : mag;
        }
      }

      long sciExp = mantissaExp + expVal;
      if (sciExp > MAX_EXPONENT) {
        errors.add(
            new ExpressionError(ExpressionErrorCode.INVALID_NUMBER, "Number is too large", span));
        return new Expr.NumberLiteral(BigDecimal.ZERO, span);
      }
      if (sciExp < MIN_EXPONENT) {
        errors.add(
            new ExpressionError(ExpressionErrorCode.INVALID_NUMBER, "Number is too small", span));
        return new Expr.NumberLiteral(BigDecimal.ZERO, span);
      }

      try {
        BigDecimal bd = new BigDecimal(text);
        if (bd.compareTo(MAX_NUMBER) > 0) {
          errors.add(
              new ExpressionError(ExpressionErrorCode.INVALID_NUMBER, "Number is too large", span));
          return new Expr.NumberLiteral(BigDecimal.ZERO, span);
        }
        return new Expr.NumberLiteral(bd, span);
      } catch (NumberFormatException e) {
        errors.add(
            new ExpressionError(
                ExpressionErrorCode.INVALID_NUMBER, "Invalid number '" + text + "'", span));
        return new Expr.NumberLiteral(BigDecimal.ZERO, span);
      }
    }

    @Override
    public Expr visitInvalidLeadingDotNumberLit(
        FlowloomExpressionParser.InvalidLeadingDotNumberLitContext ctx) {
      Span span = ctxSpan(ctx, cpToUtf16, lineIndex);
      String text = ctx.LEADING_DOT_NUMBER().getText();
      errors.add(
          new ExpressionError(
              ExpressionErrorCode.INVALID_NUMBER, "Write 0" + text + " instead of " + text, span));
      return new Expr.NumberLiteral(BigDecimal.ZERO, span);
    }

    @Override
    public Expr visitInvalidHexNumberLit(FlowloomExpressionParser.InvalidHexNumberLitContext ctx) {
      Span span = ctxSpan(ctx, cpToUtf16, lineIndex);
      String text = ctx.HEX_NUMBER().getText();
      errors.add(
          new ExpressionError(
              ExpressionErrorCode.INVALID_NUMBER,
              "Hexadecimal numbers are not supported: " + text,
              span));
      return new Expr.NumberLiteral(BigDecimal.ZERO, span);
    }

    @Override
    public Expr visitInvalidNumberLit(FlowloomExpressionParser.InvalidNumberLitContext ctx) {
      Span span = ctxSpan(ctx, cpToUtf16, lineIndex);
      String text = ctx.BAD_NUMBER().getText();
      errors.add(
          new ExpressionError(
              ExpressionErrorCode.INVALID_NUMBER, "Invalid number '" + text + "'", span));
      return new Expr.NumberLiteral(BigDecimal.ZERO, span);
    }

    @Override
    public Expr visitStringLit(FlowloomExpressionParser.StringLitContext ctx) {
      Token tok = ctx.STRING().getSymbol();
      Span span = tokenSpan(tok, cpToUtf16, lineIndex);
      String decoded = unescapeString(tok.getText(), span.start());
      return new Expr.StringLiteral(decoded, span);
    }

    @Override
    public Expr visitUnterminatedStringLit(
        FlowloomExpressionParser.UnterminatedStringLitContext ctx) {
      Span span = ctxSpan(ctx, cpToUtf16, lineIndex);
      errors.add(
          new ExpressionError(
              ExpressionErrorCode.UNTERMINATED_STRING, "Unterminated string literal", span));
      return new Expr.StringLiteral("", span);
    }

    @Override
    public Expr visitTrueLit(FlowloomExpressionParser.TrueLitContext ctx) {
      return new Expr.BooleanLiteral(true, ctxSpan(ctx, cpToUtf16, lineIndex));
    }

    @Override
    public Expr visitFalseLit(FlowloomExpressionParser.FalseLitContext ctx) {
      return new Expr.BooleanLiteral(false, ctxSpan(ctx, cpToUtf16, lineIndex));
    }

    @Override
    public Expr visitNullLit(FlowloomExpressionParser.NullLitContext ctx) {
      return new Expr.NullLiteral(ctxSpan(ctx, cpToUtf16, lineIndex));
    }

    @Override
    public Expr visitRootExpr(FlowloomExpressionParser.RootExprContext ctx) {
      Span span = ctxSpan(ctx, cpToUtf16, lineIndex);
      String symbol = ctx.ROOT().getText();
      Optional<Root> root = Root.fromSymbol(symbol);
      if (root.isEmpty()) {
        errors.add(
            new ExpressionError(
                ExpressionErrorCode.UNKNOWN_ROOT, "Unknown root '" + symbol + "'", span));
        return new Expr.RootRef(Root.JSON, span);
      }
      return new Expr.RootRef(root.get(), span);
    }

    @Override
    public Expr visitCallExpr(FlowloomExpressionParser.CallExprContext ctx) {
      Span span = ctxSpan(ctx, cpToUtf16, lineIndex);
      String name = ctx.IDENT().getText();
      List<Expr> args = new ArrayList<>();
      if (ctx.argList() != null) {
        for (FlowloomExpressionParser.ExprContext argCtx : ctx.argList().expr()) {
          args.add(visitAtDepth(argCtx, 1, true, span));
        }
      }
      return new Expr.Call(name, args, span);
    }

    @Override
    public Expr visitIdentExpr(FlowloomExpressionParser.IdentExprContext ctx) {
      Span span = ctxSpan(ctx, cpToUtf16, lineIndex);
      String name = ctx.IDENT().getText();
      if (!isInLambdaScope(name)) {
        errors.add(
            new ExpressionError(
                ExpressionErrorCode.UNKNOWN_IDENTIFIER, "Unknown identifier '" + name + "'", span));
      }
      return new Expr.Identifier(name, span);
    }

    @Override
    public Expr visitArrayLit(FlowloomExpressionParser.ArrayLitContext ctx) {
      Span span = ctxSpan(ctx, cpToUtf16, lineIndex);
      List<Expr> elements = new ArrayList<>();
      for (FlowloomExpressionParser.ExprContext elemCtx : ctx.expr()) {
        elements.add(visitAtDepth(elemCtx, 1, false, span));
      }
      return new Expr.ArrayLiteral(elements, span);
    }

    @Override
    public Expr visitObjectLit(FlowloomExpressionParser.ObjectLitContext ctx) {
      Span span = ctxSpan(ctx, cpToUtf16, lineIndex);
      List<Expr.ObjectLiteral.Entry> entries = new ArrayList<>();
      for (FlowloomExpressionParser.ObjectEntryContext entryCtx : ctx.objectEntry()) {
        FlowloomExpressionParser.ObjectKeyContext keyCtx = entryCtx.objectKey();
        String key;
        if (keyCtx.STRING() != null) {
          Token tok = keyCtx.STRING().getSymbol();
          Span keySpan = tokenSpan(tok, cpToUtf16, lineIndex);
          key = unescapeString(tok.getText(), keySpan.start());
        } else if (keyCtx.propertyName() != null) {
          key = keyCtx.propertyName().getText();
        } else {
          key = "";
        }
        Expr value = visitAtDepth(entryCtx.expr(), 1, false, span);
        entries.add(
            new Expr.ObjectLiteral.Entry(key, value, ctxSpan(entryCtx, cpToUtf16, lineIndex)));
      }
      return new Expr.ObjectLiteral(entries, span);
    }

    @Override
    public Expr visitParenExpr(FlowloomExpressionParser.ParenExprContext ctx) {
      return visitChild(ctx.expr(), false);
    }

    private boolean isInLambdaScope(String name) {
      for (Set<String> scope : lambdaScopes) {
        if (scope.contains(name)) {
          return true;
        }
      }
      return false;
    }

    private String unescapeString(String raw, int tokenUtf16Start) {
      StringBuilder sb = new StringBuilder(raw.length() - 2);
      int end = raw.length() - 1;
      for (int i = 1; i < end; i++) {
        char c = raw.charAt(i);
        if (c != '\\') {
          sb.append(c);
          continue;
        }
        int escStart = tokenUtf16Start + i;
        if (i + 1 >= end) {
          errors.add(
              new ExpressionError(
                  ExpressionErrorCode.INVALID_ESCAPE,
                  "Invalid escape sequence",
                  lineIndex.span(escStart, escStart + 1)));
          break;
        }
        char next = raw.charAt(i + 1);
        switch (next) {
          case 'n' -> {
            sb.append('\n');
            i++;
          }
          case 't' -> {
            sb.append('\t');
            i++;
          }
          case 'r' -> {
            sb.append('\r');
            i++;
          }
          case '\\' -> {
            sb.append('\\');
            i++;
          }
          case '\'' -> {
            sb.append('\'');
            i++;
          }
          case '"' -> {
            sb.append('"');
            i++;
          }
          case 'u' -> {
            if (i + 5 < end && isHex4(raw, i + 2)) {
              char ch = (char) Integer.parseInt(raw.substring(i + 2, i + 6), 16);
              if (Character.isLowSurrogate(ch)) {
                errors.add(
                    new ExpressionError(
                        ExpressionErrorCode.INVALID_ESCAPE,
                        "Invalid Unicode escape sequence",
                        lineIndex.span(escStart, escStart + 6)));
                i += 5;
              } else if (Character.isHighSurrogate(ch)) {
                if (i + 11 < end
                    && raw.charAt(i + 6) == '\\'
                    && raw.charAt(i + 7) == 'u'
                    && isHex4(raw, i + 8)) {
                  char low = (char) Integer.parseInt(raw.substring(i + 8, i + 12), 16);
                  if (Character.isLowSurrogate(low)) {
                    sb.append(ch).append(low);
                    i += 11;
                    break;
                  }
                }
                errors.add(
                    new ExpressionError(
                        ExpressionErrorCode.INVALID_ESCAPE,
                        "Invalid Unicode escape sequence",
                        lineIndex.span(escStart, escStart + 6)));
                i += 5;
              } else {
                sb.append(ch);
                i += 5;
              }
            } else {
              int escEnd = Math.min(end, i + 6);
              errors.add(
                  new ExpressionError(
                      ExpressionErrorCode.INVALID_ESCAPE,
                      "Invalid Unicode escape sequence",
                      lineIndex.span(escStart, tokenUtf16Start + escEnd)));
              i = escEnd - 1;
            }
          }
          default -> {
            errors.add(
                new ExpressionError(
                    ExpressionErrorCode.INVALID_ESCAPE,
                    "Invalid escape sequence '\\" + next + "'",
                    lineIndex.span(escStart, escStart + 2)));
            i++;
          }
        }
      }
      return sb.toString();
    }

    private static boolean isHex4(String s, int offset) {
      for (int i = 0; i < 4; i++) {
        char c = s.charAt(offset + i);
        boolean hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
        if (!hex) {
          return false;
        }
      }
      return true;
    }
  }
}
