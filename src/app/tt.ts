// The page's only Trusted Types policy. It turns a same-origin script URL into a TrustedScriptURL
// and refuses anything else. There is no createHTML: no code path writes HTML from a string.
type TT = { createPolicy(name: string, rules: { createScriptURL(u: string): string }): { createScriptURL(u: string): unknown } };

const allowed = (path: string) =>
  path.startsWith("/_astro/") || path === "/sw.js" || (import.meta.env.DEV && (path.startsWith("/src/") || path.startsWith("/node_modules/") || path.startsWith("/@")));

const policy = (globalThis as unknown as { trustedTypes?: TT }).trustedTypes?.createPolicy("collet", {
  createScriptURL(u) {
    const url = new URL(u, location.href);
    if (url.origin === location.origin && allowed(url.pathname)) return url.href;
    throw new TypeError(`Collet refused to load a script from ${url.href}`);
  },
});

/** A script URL that Trusted Types will accept. */
export const scriptURL = (u: string) => (policy ? policy.createScriptURL(u) : u) as unknown as string;
