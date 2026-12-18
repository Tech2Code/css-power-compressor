# Format vs. minify

**Formatting** changes whitespace only:

| Layout | Looks like |
|---|---|
| One Rule Per Line | `.box { width: 100%; color: red; }` |
| Structured Media Query | rules on one line, `@media` blocks expanded |
| Standard Pretty CSS | one declaration per line |
| Custom | your spacing and line-break settings |

**Minifying** puts everything on one line *and* optimizes it: `.box{width:100%;color:red}`. Pick Minimal, Standard, Maximum Safe, Production or Aggressive. Aggressive can change rendering, so review it first.
