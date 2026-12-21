import { defineTool } from "../core/tool";

export default defineTool({
  id: "keys",
  name: "Key generator",
  group: "crypto",
  title: "Key pair generator: RSA, ECDSA, Ed25519, X25519, PEM, JWK and SSH",
  description: "Generate RSA, P-256, P-384, Ed25519 and X25519 key pairs with WebCrypto, as PKCS#8 and SPKI PEM, JWK, or OpenSSH private and public keys.",
  blurb: "RSA, ECDSA, Ed25519 and X25519 pairs as PEM, JWK or OpenSSH",
  aliases: ["generate key pair", "rsa key generator", "ssh-keygen", "ed25519 key", "ecdsa key", "openssh key", "generate jwk", "private key generator", "x25519", "pem key"],
  kind: "op",
  modes: [{ id: "generate", label: "Generate", op: "keys.generate", cost: "run", noInput: true }],
  options: [
    { id: "algorithm", label: "Type", type: "select", choices: [["ed25519", "Ed25519"], ["p256", "ECDSA P-256"], ["p384", "ECDSA P-384"], ["rsa-2048", "RSA 2048"], ["rsa-3072", "RSA 3072"], ["rsa-4096", "RSA 4096"], ["x25519", "X25519 (key agreement)"]], default: "ed25519", remember: true },
    { id: "format", label: "Format", type: "select", choices: [["pem", "PEM (PKCS#8, SPKI) + SSH public"], ["openssh", "OpenSSH"], ["jwk", "JWK"]], default: "pem", remember: true },
    { id: "comment", label: "SSH comment", type: "text", default: "", placeholder: "you@host" },
  ],
  sample: "",
  check: "-----BEGIN",
  inputLabel: "Input (not used)",
  related: ["jwk", "jwt", "cert", "random"],
  prose: `Choose a key type and a format, then press Run. Each run makes a new pair; the private key, the public key and their fingerprints are all from the same run, so copy what you need before running again.

## Formats

- **PEM** gives the private key as PKCS#8 (\`BEGIN PRIVATE KEY\`), the public key as SPKI (\`BEGIN PUBLIC KEY\`), and, for RSA, ECDSA and Ed25519, the public key as an OpenSSH line you can add to \`authorized_keys\`.
- **OpenSSH** gives the private key in OpenSSH's own format (\`BEGIN OPENSSH PRIVATE KEY\`), which \`ssh\` and \`ssh-keygen\` read directly, followed by the public line. The private key has no passphrase; add one with \`ssh-keygen -p -f <file>\`.
- **JWK** gives both halves as JSON, each with a \`kid\` set to the RFC 7638 thumbprint.

The status line shows the JWK thumbprint and the OpenSSH SHA256 fingerprint, the same one \`ssh-keygen -l\` prints, so you can match the key on a server later.

## Which type

Ed25519 is small and fast and is the usual choice for SSH and for signing. Use ECDSA P-256 where a system accepts only NIST curves, as many JWT and TLS setups do. RSA keys are slower to make, and RSA 4096 can take a few seconds. X25519 is for key agreement (ECDH), not signatures, and OpenSSH has no format for it.

## Where the key comes from

Keys come from the browser's WebCrypto \`generateKey\`, in a worker in this tab. They are not stored: the output disappears when you clear it or close the tab, so save the private key somewhere only you can read. This page has no way to recover a key you did not copy.`,
});
