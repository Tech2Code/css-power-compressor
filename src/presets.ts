import { OPTIMIZER_TOGGLES, type Preset } from './types';

/** Built-in presets, in the order the UI lists them. Ids are stable: settings store them. */
export const BUILT_IN_PRESETS: readonly Preset[] = [
  // Descriptions show a sample (↵ = new line) so the presets are easy to tell apart in the menu.
  { id: 'production', label: 'Production CSS', description: 'Recommended for deploy. Single line, every safe optimization, only /*! license */ comments kept.', mode: 'minify', level: 'advanced', comments: 'preserveImportant', builtIn: true },
  { id: 'minimal', label: 'Minimal Compression', description: 'Only spaces and line breaks removed: .a{color:#ff0000;opacity:0.50}', mode: 'minify', level: 'conservative', builtIn: true },
  { id: 'standard', label: 'Standard Compression', description: 'Values shortened too: #ff0000 → red, 0.50 → .5, 500ms → .5s', mode: 'minify', level: 'standard', builtIn: true },
  { id: 'maximumSafe', label: 'Maximum Safe Compression', description: 'Also merges margin-top/right/bottom/left → margin and duplicate rules. Keeps comments.', mode: 'minify', level: 'advanced', builtIn: true },
  { id: 'aggressive', label: 'Aggressive Compression', description: '⚠ Also renames @keyframes and rebases z-index. Can break CSS used by other files.', mode: 'minify', level: 'aggressive', builtIn: true },
  { id: 'readable', label: 'Standard Readable CSS', description: 'One declaration per line:  .a {↵  color: red;↵  top: 0;↵}', mode: 'pretty', level: 'none', comments: 'preserveAll', builtIn: true },
  { id: 'oneRulePerLine', label: 'One Rule Per Line', description: 'Every rule, even @media, on one line:  .a { color: red; }  @media x { .b { top: 0; } }', mode: 'oneRulePerLine', level: 'none', comments: 'preserveAll', builtIn: true },
  { id: 'structured', label: 'Structured Media Query', description: 'Rules on one line, @media opened:  .a { color: red; }↵↵@media x {↵  .b { top: 0; }↵}', mode: 'structured', level: 'none', comments: 'preserveAll', builtIn: true },
  { id: 'preserveEverything', label: 'Preserve Everything', description: 'Same as Readable CSS: pretty-printed, every comment kept. Kept for existing settings.', mode: 'pretty', level: 'none', comments: 'preserveAll', builtIn: true },
  { id: 'custom', label: 'Custom Preset', description: 'Your custom.* layout settings with the optimization.level setting.', mode: 'custom', level: 'none', builtIn: true },
];

/** The Custom Formatting action (command and menu item). Format-only, so it never removes comments. */
export const CUSTOM_FORMAT: Preset = { id: 'customFormat', label: 'Custom Formatting', description: '', mode: 'custom', level: 'none', comments: 'preserveAll', builtIn: true };

export const BUILT_IN_PRESET_IDS = BUILT_IN_PRESETS.map((p) => p.id);

/** Validates a preset loaded from settings (untrusted JSON). Returns undefined if unusable. */
export function parseCustomPreset(value: unknown): Preset | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const v = value as Record<string, unknown>;
  const modes = ['minify', 'oneRulePerLine', 'structured', 'pretty', 'custom'];
  const levels = ['none', 'conservative', 'standard', 'advanced', 'aggressive'];
  const comments = ['preserveAll', 'preserveImportant', 'removeAll'];
  if (typeof v.name !== 'string' || v.name.trim() === '') return undefined;
  if (typeof v.mode !== 'string' || !modes.includes(v.mode)) return undefined;
  if (typeof v.level !== 'string' || !levels.includes(v.level)) return undefined;
  if (v.comments !== undefined && (typeof v.comments !== 'string' || !comments.includes(v.comments))) return undefined;
  const overrides: Record<string, boolean> = {};
  if (typeof v.overrides === 'object' && v.overrides !== null) {
    for (const [k, b] of Object.entries(v.overrides)) if (typeof b === 'boolean' && (OPTIMIZER_TOGGLES as readonly string[]).includes(k)) overrides[k] = b;
  }
  return {
    id: `user:${v.name}`,
    label: v.name,
    description: 'Custom preset',
    mode: v.mode as Preset['mode'],
    level: v.level as Preset['level'],
    comments: v.comments as Preset['comments'],
    overrides,
    builtIn: false,
  };
}
