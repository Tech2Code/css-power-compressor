/** The input could not be parsed. Line and column are 1-based, relative to the input text. */
export class ParseError extends Error {
  constructor(readonly reason: string, readonly line?: number, readonly column?: number) {
    super(line === undefined ? reason : `${reason} (line ${line}, column ${column ?? 1})`);
    this.name = 'ParseError';
  }
}

/** By name, not instanceof: the lazily loaded languages bundle has its own copy of the class. */
export const isParseError = (error: unknown): error is ParseError => error instanceof Error && error.name === 'ParseError';
