import assert from 'assert/strict';
import { collapseWhitespace, layoutTokens, opaqueEnd, spaceCombinators, splitTopLevel } from '../../src/formatter/scan';

describe('scan helpers', () => {
  it('collapses whitespace but not inside strings or comments', () => {
    assert.equal(collapseWhitespace('  a \n\t b  '), 'a b');
    assert.equal(collapseWhitespace('"a   b"  c'), '"a   b" c');
    assert.equal(collapseWhitespace("'x\n'"), "'x\n'");
    assert.equal(collapseWhitespace('a /*  keep   me */  b'), 'a /*  keep   me */ b');
  });

  it('keeps the whitespace that terminates a hex escape', () => {
    // `.\31  .b` is class "1" + descendant .b; collapsing to one space would make it `.1.b`.
    assert.equal(collapseWhitespace('.\\31   .b'), '.\\31  .b');
    assert.equal(opaqueEnd('\\31 x', 0), 4);
    assert.equal(opaqueEnd('\\+b', 0), 2);
  });

  it('splits selector lists only at depth 0', () => {
    assert.deepEqual(splitTopLevel(':is(a, b), c', ','), [':is(a, b)', ' c']);
    assert.deepEqual(splitTopLevel('[data-x="a, b"], c', ','), ['[data-x="a, b"]', ' c']);
    assert.deepEqual(splitTopLevel('a\\,b, c', ','), ['a\\,b', ' c']);
  });

  it('normalizes combinators at depth 0 only', () => {
    assert.equal(spaceCombinators('a>b+c~d', true), 'a > b + c ~ d');
    assert.equal(spaceCombinators('a > b + c', false), 'a>b+c');
    assert.equal(spaceCombinators('li:nth-child(2n+1)', true), 'li:nth-child(2n+1)');
    assert.equal(spaceCombinators('[class~="x"]>a', true), '[class~="x"] > a');
    assert.equal(spaceCombinators('.a\\+b', true), '.a\\+b');
    assert.equal(spaceCombinators('> .child', false), '>.child');
    assert.equal(spaceCombinators('>.child', true), '> .child');
    assert.equal(spaceCombinators('a>>>b', true), 'a >>> b');
  });

  describe('layoutTokens', () => {
    it('ignores whitespace and the last semicolon around punctuation', () => {
      assert.deepEqual(layoutTokens('.a  >  .b{color:red;}'), layoutTokens('.a>.b {\n  color: red\n}'));
    });

    it('keeps whitespace between two words significant', () => {
      assert.notDeepEqual(layoutTokens('.a .b{}'), layoutTokens('.a.b{}'));
    });

    it('keeps strings and hex escapes as single tokens', () => {
      assert.ok(layoutTokens('a{content:"x  y"}').includes('"x  y"'));
      assert.ok(layoutTokens('.\\31 23{}').includes('\\31 '));
    });

    it('normalizes comment padding', () => {
      assert.deepEqual(layoutTokens('/*x*/a{}'), layoutTokens('/* x */a{}'));
      assert.deepEqual(layoutTokens('/*!x*/a{}'), layoutTokens('/*! x */a{}'));
    });

    it('notices a dropped declaration', () => {
      assert.notDeepEqual(layoutTokens('a{x:1;y:2}'), layoutTokens('a{x:1}'));
    });
  });
});
