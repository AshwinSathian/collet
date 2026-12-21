import { defineTool } from "../core/tool";

export default defineTool({
  id: "jwk",
  name: "JWK and PEM",
  group: "web",
  title: "JWK to PEM and PEM to JWK converter",
  description: "Convert keys between PEM and JWK, including old PKCS#1 and SEC1 files and OpenSSH public keys. Public key from private key, RFC 7638 thumbprint.",
  blurb: "PEM to JWK and back, public key from private, thumbprints",
  aliases: ["jwk to pem", "pem to jwk", "jwks", "json web key", "jwk thumbprint", "rfc 7638", "public key from private key", "rsa private key", "ssh key to jwk", "kid"],
  kind: "op",
  modes: [
    { id: "convert", label: "Convert", op: "jwk.convert" },
    { id: "public", label: "Public key", op: "jwk.public" },
    { id: "thumbprint", label: "Thumbprint", op: "jwk.thumbprint" },
  ],
  options: [
    { id: "pem", label: "PEM form", type: "select", choices: [["pkcs8", "PKCS#8 / SPKI"], ["pkcs1", "PKCS#1 (RSA only)"]], default: "pkcs8", remember: true, when: { mode: ["convert"] } },
    { id: "kid", label: "Add kid", type: "toggle", default: false, remember: true, when: { mode: ["convert"] }, help: "Sets kid to the RFC 7638 thumbprint" },
    { id: "hash", label: "Hash", type: "select", choices: [["sha256", "SHA-256"], ["sha384", "SHA-384"], ["sha512", "SHA-512"]], default: "sha256", remember: true, when: { mode: ["thumbprint"] } },
  ],
  sample: "-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEEyEoLMvBRu8LicUC+iHH+FG4wBZb\n8hlLts2EGtcOIdgAvY8dNzqd5rWw7PO+4dJF0uiCSfsH4xqT3WazQEwW0A==\n-----END PUBLIC KEY-----\n",
  check: '"kty": "EC"',
  inputLabel: "Key",
  accept: ".pem,.key,.pub,.crt,.cer,.csr,.jwk,.json,application/json,text/plain",
  related: ["jwt", "keys", "cert", "hash"],
  prose: `Paste a key and **Convert** picks the direction from what you pasted: PEM becomes a JWK, a JWK becomes PEM. Several PEM blocks become one JWK set, and a JWK set becomes one PEM block per key.

## What it reads

- PKCS#8 private keys (\`BEGIN PRIVATE KEY\`) and SPKI public keys (\`BEGIN PUBLIC KEY\`).
- The older forms \`BEGIN RSA PRIVATE KEY\`, \`BEGIN RSA PUBLIC KEY\` (PKCS#1) and \`BEGIN EC PRIVATE KEY\` (SEC1). They are re-wrapped as PKCS#8 or SPKI first, and a note says so.
- The public key inside a certificate or a certificate request.
- OpenSSH public key lines (\`ssh-ed25519\`, \`ssh-rsa\`, \`ecdsa-sha2-nistp256\` and the other NIST curves).
- RSA, EC on P-256, P-384 and P-521, Ed25519 and X25519.

Encrypted private keys are refused with the command that decrypts them. Keys on curves the browser's WebCrypto cannot import, such as secp256k1, are refused by name.

## Public key and thumbprint

**Public key** drops the private members and answers in the form you pasted: a JWK stays a JWK, PEM comes back as SPKI PEM followed by the same key as an OpenSSH line.

**Thumbprint** is the RFC 7638 hash of the required public members, in Base64url. It is the same for a key's private and public halves and for its PEM and JWK forms, which makes it a good \`kid\`. Turn on **Add kid** in Convert to set it.

A JWK's \`alg\`, \`use\` and \`kid\` have no place in PEM; converting to PEM drops them and lists what was dropped. Everything runs on WebCrypto in this tab, and the output is a private key whenever the input was.`,
});
