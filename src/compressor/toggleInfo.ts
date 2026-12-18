import type { OptimizerToggle } from '../types';

export interface ToggleInfo {
  id: OptimizerToggle;
  group: 'General' | 'Colors' | 'Values' | 'Rules' | 'Risky';
  label: string;
  /** Shown as a tooltip and in docs/SETTINGS.md. */
  detail: string;
}

export const TOGGLE_INFO: readonly ToggleInfo[] = [
  { id: 'whitespace', group: 'General', label: 'Whitespace inside values', detail: 'rgba(0, 0, 0) → rgba(0,0,0). Layout whitespace is set by the format mode.' },
  { id: 'emptyRules', group: 'General', label: 'Remove empty rules and blocks', detail: '.a{} and @media x{} are removed.' },
  { id: 'charset', group: 'General', label: 'Normalize @charset', detail: 'Keeps a single @charset at the top, only when needed.' },
  { id: 'colorHex', group: 'Colors', label: 'Short hex', detail: '#ff0000 → #f00 (colors may be written as hex).' },
  { id: 'colorRgb', group: 'Colors', label: 'rgb() output', detail: 'Colors may be written as rgb()/rgba() when shorter.' },
  { id: 'colorHsl', group: 'Colors', label: 'hsl() output', detail: 'Colors may be written as hsl()/hsla() when shorter.' },
  { id: 'colorNames', group: 'Colors', label: 'Named colors', detail: '#ff0000 → red when shorter.' },
  { id: 'colorTransparent', group: 'Colors', label: 'transparent keyword', detail: 'rgba(0,0,0,0) → transparent, where your browser targets support it.' },
  { id: 'numbersAndUnits', group: 'Values', label: 'Numbers, zeros and units', detail: '0.50 → .5, 0px → 0 where safe, 500ms → .5s.' },
  { id: 'quotes', group: 'Values', label: 'Quotes in strings', detail: "Normalizes string quotes, e.g. 'a' → \"a\"." },
  { id: 'urls', group: 'Values', label: 'url() values', detail: 'url("a.png") → url(a.png) when safe.' },
  { id: 'fonts', group: 'Values', label: 'Font values', detail: 'font-weight: bold → 700, unquotes safe family names.' },
  { id: 'valueNormalization', group: 'Values', label: 'Other value normalization', detail: 'Gradients, positions, transforms, timing functions, display, unicode-range, initial, shorthand value order.' },
  { id: 'calc', group: 'Values', label: 'Reduce calc()', detail: 'calc(10px + 20px) → 30px when the result is known.' },
  { id: 'selectors', group: 'Rules', label: 'Selectors', detail: 'Minifies selectors and removes duplicates inside a selector list.' },
  { id: 'atRuleParams', group: 'Rules', label: '@media / @supports parameters', detail: '@media (max-width: 10px) → @media (max-width:10px).' },
  { id: 'duplicatesAndShorthands', group: 'Rules', label: 'Duplicates and shorthands', detail: 'Removes duplicate declarations and merges longhands (margin-top…) into shorthands.' },
  { id: 'mergeRules', group: 'Rules', label: 'Merge rules', detail: 'Merges adjacent rules with the same selector or the same declarations, keeping cascade order.' },
  { id: 'overridden', group: 'Rules', label: 'Discard overridden', detail: 'Drops at-rules such as @keyframes that a later one of the same name overrides.' },
  { id: 'customProperties', group: 'Risky', label: 'Optimize custom property values', detail: 'Minifies colors and units inside --custom-properties. Scripts reading them with getPropertyValue() see different text.' },
  { id: 'unusedAtRules', group: 'Risky', label: 'Remove unused @keyframes/@font-face/@counter-style', detail: 'Breaks them when another file or a script uses them.' },
  { id: 'identifiers', group: 'Risky', label: 'Rename/merge identifiers', detail: 'Shortens @keyframes and counter names. Breaks names referenced from other files or scripts.' },
  { id: 'zindex', group: 'Risky', label: 'Rebase z-index', detail: 'z-index: 100, 200 → 1, 2. Breaks stacking against z-index values in other files.' },
];
