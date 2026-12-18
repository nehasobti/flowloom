grammar FlowloomExpression;

parse
  : expr EOF
  ;

expr
  : lambdaExpr
  | ternaryExpr
  ;

lambdaExpr
  : IDENT ARROW expr                                    # SingleParamLambda
  | LPAREN paramList RPAREN ARROW expr                  # MultiParamLambda
  ;

paramList
  : IDENT (COMMA IDENT)*
  ;

ternaryExpr
  : coalesceExpr (QUESTION expr COLON ternaryExpr)?
  ;

coalesceExpr
  : orExpr (QUESTION_QUESTION orExpr)*
  ;

orExpr
  : andExpr (OR_OR andExpr)*
  ;

andExpr
  : equalityExpr (AND_AND equalityExpr)*
  ;

equalityExpr
  : relationalExpr ((EQ_EQ | BANG_EQ) relationalExpr)*
  ;

relationalExpr
  : additiveExpr ((LT | LT_EQ | GT | GT_EQ) additiveExpr)*
  ;

additiveExpr
  : multiplicativeExpr ((PLUS | MINUS) multiplicativeExpr)*
  ;

multiplicativeExpr
  : unaryExpr ((STAR | SLASH | PERCENT) unaryExpr)*
  ;

unaryExpr
  : (BANG | MINUS) unaryExpr                            # PrefixUnary
  | postfixExpr                                         # PostfixPassthrough
  ;

postfixExpr
  : primaryExpr postfixOp*
  ;

postfixOp
  : DOT propertyName                                    # MemberAccess
  | QUESTION_DOT propertyName                           # NullSafeMemberAccess
  | LBRACKET indexOrSlice RBRACKET                      # IndexOrSliceAccess
  | QUESTION_DOT LBRACKET indexOrSlice RBRACKET         # NullSafeIndexOrSliceAccess
  ;

indexOrSlice
  : expr                                                # IndexArg
  | from=expr? COLON to=expr?                           # SliceArg
  ;

primaryExpr
  : NUMBER                                              # NumberLit
  | HEX_NUMBER                                          # InvalidHexNumberLit
  | LEADING_DOT_NUMBER                                  # InvalidLeadingDotNumberLit
  | BAD_NUMBER                                          # InvalidNumberLit
  | STRING                                              # StringLit
  | UNTERMINATED_STRING                                 # UnterminatedStringLit
  | TRUE                                                # TrueLit
  | FALSE                                               # FalseLit
  | NULL                                                # NullLit
  | ROOT                                                # RootExpr
  | IDENT LPAREN argList? RPAREN                        # CallExpr
  | IDENT                                               # IdentExpr
  | LBRACKET (expr (COMMA expr)*)? RBRACKET             # ArrayLit
  | LBRACE (objectEntry (COMMA objectEntry)*)? RBRACE   # ObjectLit
  | LPAREN expr RPAREN                                  # ParenExpr
  ;

argList
  : expr (COMMA expr)*
  ;

objectEntry
  : objectKey COLON expr
  ;

objectKey
  : propertyName
  | STRING
  | UNTERMINATED_STRING
  ;

propertyName
  : IDENT
  | TRUE
  | FALSE
  | NULL
  ;

// Keywords (before IDENT)
TRUE : 'true' ;
FALSE : 'false' ;
NULL : 'null' ;

// Operators (multi-char before single-char)
ARROW : '=>' ;
QUESTION_QUESTION : '??' ;
QUESTION_DOT : '?.' {_input.LA(1) < '0' || _input.LA(1) > '9'}? ;
OR_OR : '||' ;
AND_AND : '&&' ;
EQ_EQ : '==' ;
BANG_EQ : '!=' ;
LT_EQ : '<=' ;
GT_EQ : '>=' ;

QUESTION : '?' ;
COLON : ':' ;
DOT : '.' ;
COMMA : ',' ;
LPAREN : '(' ;
RPAREN : ')' ;
LBRACKET : '[' ;
RBRACKET : ']' ;
LBRACE : '{' ;
RBRACE : '}' ;
PLUS : '+' ;
MINUS : '-' ;
STAR : '*' ;
SLASH : '/' ;
PERCENT : '%' ;
BANG : '!' ;
LT : '<' ;
GT : '>' ;

// Numbers (valid and explicitly-flagged invalid forms)
HEX_NUMBER : '0' [xX] [0-9a-fA-F]* ;
LEADING_DOT_NUMBER : '.' [0-9]+ ([eE] [+-]? [0-9]+)? ;
BAD_NUMBER
  : [0-9]+ '.' [0-9]+ '.' [0-9.eE+-]*
  | [0-9]+ '.'
  | [0-9]+ ('.' [0-9]+)? [eE] [+-]?
  ;
NUMBER : [0-9]+ ('.' [0-9]+)? ([eE] [+-]? [0-9]+)? ;

// Strings
STRING
  : '"' ( '\\' . | ~["\\\r\n] )* '"'
  | '\'' ( '\\' . | ~['\\\r\n] )* '\''
  ;

UNTERMINATED_STRING
  : '"' ( '\\' . | ~["\\\r\n] )* '\\'?
  | '\'' ( '\\' . | ~['\\\r\n] )* '\\'?
  ;

// Roots and identifiers
ROOT : '$' [a-zA-Z_][a-zA-Z0-9_]* ;
IDENT : [a-zA-Z_][a-zA-Z0-9_]* ;

// Whitespace and fallback
WS : [ \t\r\n]+ -> skip ;
UNKNOWN_CHAR : . ;
