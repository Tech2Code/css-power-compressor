import postcss, { type Root } from 'postcss';
import cssnano from 'cssnano';
import advancedPreset from 'cssnano/presets/advanced';
import defaultPreset from 'cssnano/presets/default';
import { OPTIMIZER_TOGGLES, type OptimizationLevel, type OptimizerOverrides, type OptimizerToggle } from '../types';

type Toggles = Record<OptimizerToggle, boolean>;

const CONSERVATIVE: readonly OptimizerToggle[] = ['whitespace', 'emptyRules', 'charset'];
const STANDARD: readonly OptimizerToggle[] = [
  ...CONSERVATIVE, 'colorHex', 'colorRgb', 'colorHsl', 'colorNames', 'colorTransparent',
  'numbersAndUnits', 'quotes', 'urls', 'fonts', 'valueNormalization', 'selectors', 'atRuleParams',
];
const ADVANCED: readonly OptimizerToggle[] = [...STANDARD, 'calc', 'duplicatesAndShorthands', 'mergeRules', 'overridden'];
const AGGRESSIVE: readonly OptimizerToggle[] = [...ADVANCED, 'customProperties', 'unusedAtRules', 'identifiers', 'zindex'];

const LEVEL_TOGGLES: Record<OptimizationLevel, readonly OptimizerToggle[]> = {
  none: [], conservative: CONSERVATIVE, standard: STANDARD, advanced: ADVANCED, aggressive: AGGRESSIVE,
};

/** Toggles that can change rendering in some stylesheets; the UI marks them. */
export const RISKY_TOGGLES: readonly OptimizerToggle[] = ['customProperties', 'unusedAtRules', 'identifiers', 'zindex'];

/** The cssnano transforms behind each simple toggle. Colors, merging and custom properties are handled below. */
const PLUGINS: Partial<Record<OptimizerToggle, readonly string[]>> = {
  whitespace: ['normalizeWhitespace'],
  emptyRules: ['discardEmpty'],
  charset: ['normalizeCharset'],
  numbersAndUnits: ['convertValues'],
  quotes: ['normalizeString'],
  urls: ['normalizeUrl'],
  fonts: ['minifyFontValues'],
  valueNormalization: [
    'minifyGradients', 'reduceInitial', 'normalizeDisplayValues', 'reduceTransforms',
    'normalizeTimingFunctions', 'orderedValues', 'normalizeUnicode', 'normalizeRepeatStyle', 'normalizePositions',
  ],
  selectors: ['minifySelectors', 'uniqueSelectors'],
  atRuleParams: ['minifyParams'],
  calc: ['calc'],
  duplicatesAndShorthands: ['merge'],
  overridden: ['discardOverridden'],
  unusedAtRules: ['discardUnused'],
  identifiers: ['mergeIdents', 'reduceIdents'],
  zindex: ['zindex'],
};

const COLOR_TOGGLES = ['colorHex', 'colorRgb', 'colorHsl', 'colorNames', 'colorTransparent'] as const;

/** The effective toggles: the level's defaults with the user's overrides on top. */
export function resolveToggles(level: OptimizationLevel, overrides: OptimizerOverrides = {}): Toggles {
  const on = new Set(LEVEL_TOGGLES[level]);
  const toggles = {} as Toggles;
  for (const t of OPTIMIZER_TOGGLES) toggles[t] = level === 'none' ? false : (overrides[t] ?? on.has(t));
  return toggles;
}

interface CssnanoConfig {
  preset: typeof defaultPreset | typeof advancedPreset;
  disable: string[];
  options: Record<string, Record<string, unknown>>;
  browserslist: Record<string, string>;
}

/** Builds inline cssnano options. They are never empty, so cssnano never loads a cssnano.config.js. */
export function cssnanoConfig(toggles: Toggles, browserslist: { query?: string; path?: string }): CssnanoConfig {
  const needsAdvanced = toggles.unusedAtRules || toggles.identifiers || toggles.zindex;
  const preset = needsAdvanced ? advancedPreset : defaultPreset;
  // Comments are filtered by the engine before cssnano runs, so cssnano never removes one.
  const disable = new Set<string>(['discardComments']);
  for (const [toggle, plugins] of Object.entries(PLUGINS) as [OptimizerToggle, readonly string[]][]) {
    if (!toggles[toggle] && (needsAdvanced || !['unusedAtRules', 'identifiers', 'zindex'].includes(toggle))) {
      plugins.forEach((p) => disable.add(p));
    }
  }
  const options: CssnanoConfig['options'] = {};
  if (COLOR_TOGGLES.some((t) => toggles[t])) {
    // `true` leaves the plugin default, which already respects the browser targets.
    const colormin: Record<string, unknown> = { transformCustomProperties: toggles.customProperties };
    if (!toggles.colorHex) colormin.hex = false;
    if (!toggles.colorRgb) colormin.rgb = false;
    if (!toggles.colorHsl) colormin.hsl = false;
    if (!toggles.colorNames) colormin.name = false;
    if (!toggles.colorTransparent) colormin.transparent = false;
    options.colormin = colormin;
  } else {
    disable.add('colormin');
  }
  if (toggles.numbersAndUnits) options.convertValues = { transformCustomProperties: toggles.customProperties };
  if (toggles.duplicatesAndShorthands && !toggles.mergeRules) options.merge = { rules: false };
  return { preset, disable: [...disable], options, browserslist: browserslist.query ? { query: browserslist.query } : browserslist.path ? { path: browserslist.path } : { query: 'defaults' } };
}

/**
 * Runs cssnano on the tree in place and returns the optimized tree. Unless the customProperties
 * toggle is on, every custom property value is swapped for a unique placeholder first and put back
 * after: only colormin and convertValues have an option to leave them alone, and others (calc, for
 * one) rewrote `--x: calc(0.75em - 1px)` to `calc(.75em - 1px)`, text that scripts may read.
 */
export async function optimize(root: Root, toggles: Toggles, browserslist: { query?: string; path?: string }): Promise<Root> {
  if (!Object.values(toggles).some(Boolean)) return root;
  const kept: { value: string; raw: unknown }[] = [];
  if (!toggles.customProperties) {
    root.walkDecls(/^--/, (decl) => {
      kept.push({ value: decl.value, raw: decl.raws.value });
      decl.value = `cpccustomprop${kept.length - 1}x`;
      delete decl.raws.value;
    });
  }
  const result = await postcss([cssnano(cssnanoConfig(toggles, browserslist) as Parameters<typeof cssnano>[0])]).process(root, { from: browserslist.path });
  if (kept.length) {
    result.root.walkDecls(/^--/, (decl) => {
      const original = kept[Number(/^cpccustomprop(\d+)x$/.exec(decl.value)?.[1] ?? NaN)];
      if (!original) return;
      decl.value = original.value;
      if (original.raw !== undefined) decl.raws.value = original.raw as typeof decl.raws.value;
    });
  }
  return result.root;
}
