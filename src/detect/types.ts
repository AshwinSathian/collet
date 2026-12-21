export interface Match {
  /** One line naming what was found, with specifics: "JWT, RS256, expired 3 days ago". */
  summary: string;
  /** True only when the shape leaves no doubt. The home page runs a tool inline only for these. */
  certain: boolean;
}

export interface Detector {
  id: string;
  tool: string;
  mode?: string;
  /** Receives at most the first 64 KB of the paste, trimmed. Must be cheap and must not throw. */
  test(s: string): Match | null;
}
