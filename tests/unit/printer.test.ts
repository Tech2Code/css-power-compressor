import assert from 'assert/strict';
import { run } from './helpers';

const SPEC_INPUT = `.box {
  width: 100%;
  color: red;
}

.title {
  font-size: 20px;
}
`;

const MEDIA_INPUT = `.infoPanel{width:100%;color:red}
@media (max-width: 899px) {
.infoPanel {left: 12px; right: 12px; bottom: calc(var(--stripH) + var(--safeB) + 62px); max-height: 34svh; padding: 10px 12px 12px 14px; border-radius: 16px}
.infoPanel .panelTitle { margin: 0 30px 6px 0; font-size: 16.8px; }
.infoPanel .panelText { font-size: 14.4px; line-height: 1.45; }
.infoPanel .panelMedia { max-height: 18svh; margin-bottom: 8px; }
}`;

describe('printer: the five modes', () => {
  it('Mode 1 minify matches the spec example', async () => {
    assert.equal(await run(SPEC_INPUT, 'minify'), '.box{width:100%;color:red}.title{font-size:20px}');
  });

  it('Mode 2 one rule per line matches the spec example', async () => {
    assert.equal(await run(SPEC_INPUT, 'oneRulePerLine'), '.box { width: 100%; color: red; }\n.title { font-size: 20px; }\n');
  });

  it('Mode 3 structured media query matches the spec example exactly', async () => {
    const expected = `.infoPanel { width: 100%; color: red; }

@media (max-width: 899px) {
  .infoPanel { left: 12px; right: 12px; bottom: calc(var(--stripH) + var(--safeB) + 62px); max-height: 34svh; padding: 10px 12px 12px 14px; border-radius: 16px; }
  .infoPanel .panelTitle { margin: 0 30px 6px 0; font-size: 16.8px; }
  .infoPanel .panelText { font-size: 14.4px; line-height: 1.45; }
  .infoPanel .panelMedia { max-height: 18svh; margin-bottom: 8px; }
}
`;
    assert.equal(await run(MEDIA_INPUT, 'structured'), expected);
  });

  it('Mode 3 expands nested at-rules and keeps order and comments', async () => {
    const css = '@media (min-width:1px){.a{x:1}/* note */@supports (display:grid){.b{y:2}@media print{.c{z:3}}}.d{w:4}}';
    assert.equal(
      await run(css, 'structured'),
      `@media (min-width:1px) {
  .a { x: 1; }

  /* note */
  @supports (display:grid) {
    .b { y: 2; }

    @media print {
      .c { z: 3; }
    }
  }

  .d { w: 4; }
}
`,
    );
  });

  it('Structured: a blank line before a comment that follows a rule, not at the start of a block', async () => {
    assert.equal(
      await run('/* top */.a{x:1}/* section */.b{y:2}@media print{/* first */.c{z:3}/* later */.d{w:4}}', 'structured'),
      '/* top */\n.a { x: 1; }\n\n/* section */\n.b { y: 2; }\n\n@media print {\n  /* first */\n  .c { z: 3; }\n\n  /* later */\n  .d { w: 4; }\n}\n',
    );
  });

  it('Structured: a same-line comment after a rule moves to its own line; after a declaration it stays', async () => {
    assert.equal(await run('@media print { .a { x: 1; } /* next */ .b { y: 2; } }', 'structured'), '@media print {\n  .a { x: 1; }\n\n  /* next */\n  .b { y: 2; }\n}\n');
    assert.equal(await run('.a {\n  x: 1; /* why */\n  y: 2;\n}', 'pretty'), '.a {\n  x: 1; /* why */\n  y: 2;\n}\n');
  });

  it('Pretty: no blank line between rules, one around @media blocks', async () => {
    assert.equal(
      await run('.a{x:1}.b{y:2}@media print{.c{z:3}.d{w:4}}.e{v:5}', 'pretty'),
      '.a {\n  x: 1;\n}\n.b {\n  y: 2;\n}\n\n@media print {\n  .c {\n    z: 3;\n  }\n  .d {\n    w: 4;\n  }\n}\n\n.e {\n  v: 5;\n}\n',
    );
  });

  it('Mode 4 pretty matches the spec example', async () => {
    assert.equal(await run('.box{width:100%;color:red}', 'pretty'), '.box {\n  width: 100%;\n  color: red;\n}\n');
  });

  it('Mode 2 keeps whole at-rule groups on one line', async () => {
    assert.equal(await run('@media print{.a{x:1}.b{y:2}}', 'oneRulePerLine'), '@media print { .a { x: 1; } .b { y: 2; } }\n');
  });

  it('Mode 5 custom: tabs, no spaces, no blank lines, inline declarations', async () => {
    const out = await run('@media print{.a,.b{x:1;y:2}}.c>.d{z:3}', 'pretty', {
      layout: { indent: '\t', spaceBeforeBrace: false, spaceAfterColon: false, spaceAroundCombinators: false, selectorsOnSeparateLines: false, leafRules: 'inline', blankLinesAroundBlocks: 0, trailingSemicolon: false, finalNewline: false },
    });
    assert.equal(out, '@media print{\n\t.a,.b{ x:1; y:2 }\n}\n.c>.d{ z:3 }');
  });

  it('custom: selector line breaks, blank lines and padded comments', async () => {
    const out = await run('/*a*/.a,.b{x:1}.c{y:2}', 'pretty', { layout: { blankLinesBetweenRules: 2, commentSpacing: 'padded' } });
    assert.equal(out, '/* a */\n.a,\n.b {\n  x: 1;\n}\n\n\n.c {\n  y: 2;\n}\n');
  });

  it('padded comments keep the /*! marker together', async () => {
    assert.equal(await run('/*!license*/', 'pretty', { layout: { commentSpacing: 'padded' } }), '/*! license */\n');
  });

  it('formats an empty file to an empty string', async () => {
    for (const mode of ['minify', 'oneRulePerLine', 'structured', 'pretty'] as const) assert.equal(await run('', mode), '');
    assert.equal(await run('  \n\n ', 'pretty'), '');
  });

  it('keeps empty rules (formatting does not optimize)', async () => {
    assert.equal(await run('.a{}', 'pretty'), '.a {}\n');
    assert.equal(await run('.a{}', 'minify'), '.a{}');
  });

  it('keeps trailing comments on their line and comments between selectors', async () => {
    assert.equal(await run('.a {\n  color: red; /* why */\n  top: 0;\n}', 'pretty'), '.a {\n  color: red; /* why */\n  top: 0;\n}\n');
    assert.equal(await run('.a /* x */ , .b{c:d}', 'oneRulePerLine'), '.a /* x */, .b { c: d; }\n');
  });

  it('keeps legacy hacks and !important', async () => {
    assert.equal(await run('.a{*zoom:1;_height:1px;color:red ! important}', 'minify'), '.a{*zoom:1;_height:1px;color:red!important}');
    assert.equal(await run('.a{color:red!important}', 'oneRulePerLine'), '.a { color: red !important; }\n');
  });

  it('keeps multi-line values on their lines in pretty mode, joins them otherwise', async () => {
    const css = '.g{grid-template-areas:\n    "a b"\n    "c d";}';
    assert.equal(await run(css, 'pretty'), '.g {\n  grid-template-areas: "a b"\n    "c d";\n}\n');
    assert.equal(await run(css, 'minify'), '.g{grid-template-areas:"a b" "c d"}');
  });

  it('keeps an empty custom property valid', async () => {
    assert.equal(await run(':root{--x: ;}', 'minify'), ':root{--x: }');
  });

  it('prints statements and root-level declarations with semicolons', async () => {
    assert.equal(await run('@import "a.css";@layer a,b;', 'minify'), '@import "a.css";@layer a,b;');
    // A selection of declarations keeps every `;` so it can sit inside a rule.
    assert.equal(await run('color:red;top:0', 'minify'), 'color:red;top:0;');
  });

  it('drops the optional space before ( in minified at-rules', async () => {
    assert.equal(await run('@media (min-width: 1px) { .a { x: 1 } }', 'minify'), '@media(min-width: 1px){.a{x:1}}');
  });

  it('nesting: nested rules are blocks', async () => {
    assert.equal(await run('.a{color:red;&:hover{color:blue}}', 'structured'), '.a {\n  color: red;\n  &:hover { color: blue; }\n}\n');
    assert.equal(await run('.a{color:red;&:hover{color:blue}}', 'minify'), '.a{color:red;&:hover{color:blue}}');
  });
});
