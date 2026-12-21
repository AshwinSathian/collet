// Temporal: native where the engine has it, the polyfill elsewhere (Node 24, older Safari).
type TemporalNS = typeof import("temporal-polyfill").Temporal;
export async function getTemporal(): Promise<TemporalNS> {
  const g = (globalThis as { Temporal?: TemporalNS }).Temporal;
  return g ?? (await import("temporal-polyfill")).Temporal;
}
