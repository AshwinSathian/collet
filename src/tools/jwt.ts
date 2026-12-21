import { defineTool } from "../core/tool";

export default defineTool({
  id: "jwt",
  name: "JWT decode",
  group: "web",
  title: "JWT decoder, verifier and signer",
  description: "Decode a JSON Web Token, check its signature against a secret, PEM key, certificate or JWKS, and sign test tokens. Times shown in UTC and local time.",
  blurb: "Decode, verify and sign tokens, with expiry in plain words",
  aliases: ["jwt decoder", "jwt.io", "decode token", "json web token", "verify jwt", "jwt debugger", "bearer token", "id token", "access token", "jws", "sign jwt"],
  kind: "op",
  modes: [
    { id: "decode", label: "Decode", op: "jwt.decode" },
    { id: "verify", label: "Verify", op: "jwt.verify" },
    { id: "sign", label: "Sign", op: "jwt.sign" },
  ],
  options: [
    { id: "part", label: "Show", type: "select", choices: [["all", "Everything"], ["payload", "Payload only"], ["header", "Header only"]], default: "all", remember: true, when: { mode: ["decode", "verify"] } },
    { id: "alg", label: "Algorithm", type: "select", choices: [["HS256", "HS256"], ["HS384", "HS384"], ["HS512", "HS512"], ["RS256", "RS256"], ["RS384", "RS384"], ["RS512", "RS512"], ["PS256", "PS256"], ["PS384", "PS384"], ["PS512", "PS512"], ["ES256", "ES256"], ["ES384", "ES384"], ["ES512", "ES512"], ["EdDSA", "EdDSA (Ed25519)"]], default: "HS256", remember: true, when: { mode: ["sign"] } },
    { id: "secretEnc", label: "Secret is", type: "select", choices: [["text", "Text"], ["base64", "Base64"], ["hex", "Hex"]], default: "text", remember: true, when: { mode: ["verify", "sign"] } },
    { id: "kid", label: "kid", type: "text", default: "", placeholder: "optional key ID", when: { mode: ["sign"] } },
  ],
  secondInput: { id: "key", label: "Key", secret: true, placeholder: "HS secret, PEM key, certificate, JWK or JWKS", sample: "your-256-bit-secret", when: { mode: ["verify", "sign"] }, below: true },
  sample: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  check: '"name": "John Doe"',
  inputLabel: "Token",
  related: ["jwk", "cert", "keys", "secrets", "hash"],
  prose: `Paste a token and its header and payload appear as formatted JSON. A leading \`Bearer \` is ignored. Every time claim (\`iat\`, \`nbf\`, \`exp\`, \`auth_time\`) is written out in UTC, in this device's time zone, and as a distance from now, such as "expired 3 days ago".

## Verify

Choose **Verify** and put the key in the Key field. It takes a shared secret for HS256, HS384 and HS512, as text, Base64 or hex. For the other algorithms it takes a PEM public key, a certificate, a JWK or a whole JWK set; with a set, the key is picked by the token's \`kid\`. A private key also works: only its public half is used.

The page refuses a public key for a token whose header says HS. Accepting one is the "algorithm confusion" attack, where a server checks an HMAC against its own public key, which an attacker also has.

## Warnings

You get a note when \`alg\` is \`none\`, when the token has expired or is not valid yet, when a time looks like milliseconds instead of seconds, and when an HS secret is shorter than RFC 7518 requires (32 bytes for HS256). Verify checks the signature only. It does not check the issuer, the audience or whether you should trust the key.

## Sign

**Sign** turns a JSON payload into a token, for tests and local development. Pick the algorithm, paste a secret or a private key (PKCS#8, PKCS#1 or SEC1 PEM, or a JWK), and add a \`kid\` if your verifier needs one.

The Key field is never saved and never put in a share link. The token itself stays in this tab's session until you clear it.`,
});
