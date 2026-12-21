import { defineTool } from "../core/tool";

export default defineTool({
  id: "password-hash",
  name: "Password hash",
  group: "crypto",
  title: "bcrypt, argon2id and scrypt: hash, verify and decode",
  description: "Hash a password with argon2id, bcrypt or scrypt, check a password against a stored hash, and read the cost settings inside a hash string.",
  blurb: "bcrypt, argon2id and scrypt: hash, verify, read the settings",
  aliases: ["bcrypt", "argon2", "argon2id", "scrypt", "password hash", "bcrypt generator", "bcrypt checker", "verify bcrypt", "$2b$", "$2y$", "crypt"],
  kind: "op",
  modes: [
    { id: "decode", label: "Decode", op: "password-hash.decode" },
    { id: "verify", label: "Verify", op: "password-hash.verify", cost: "run" },
    { id: "hash", label: "Hash", op: "password-hash.hash", cost: "run", noInput: true },
  ],
  options: [
    { id: "password", label: "Password", type: "text", default: "", secret: true, when: { mode: ["verify", "hash"] } },
    { id: "algorithm", label: "Algorithm", type: "select", choices: [["argon2id", "argon2id"], ["bcrypt", "bcrypt"], ["scrypt", "scrypt"]], default: "argon2id", remember: true, when: { mode: ["hash"] } },
    { id: "params", label: "Settings", type: "text", default: "", placeholder: "OWASP defaults", when: { mode: ["hash"] } },
  ],
  sample: "$2b$12$FiybyhozgdPBQ2iXWNbln.EkeIeA/LU5A5xPYD0Q0TX8QN1Xii/7W",
  check: "Cost",
  inputLabel: "Hash",
  related: ["hash", "random", "keys", "secrets"],
  prose: `**Decode** reads a stored hash and lays out what is inside it: the algorithm and variant, the cost settings, the salt and the hash length. It flags settings below the OWASP minimums (bcrypt cost 10; argon2id with 19 MiB and 2 passes; scrypt with N = 2^17, r = 8, p = 1). It also names md5crypt, sha256crypt, sha512crypt, yescrypt and PBKDF2 strings, but cannot check passwords against those.

## Verify

Paste the stored hash on the left, type the password in **Password** and press Run. The answer is "Match" or "No match". bcrypt (\`$2a$\`, \`$2b$\`, \`$2y$\`), argon2 (\`$argon2id$\`, \`$argon2i$\`, \`$argon2d$\` with v=19) and scrypt in passlib's \`$scrypt$ln=…,r=…,p=…$salt$hash\` form can be checked. The sample is a bcrypt hash of \`correct horse battery staple\`.

bcrypt reads only the first 72 bytes of a password. Every bcrypt library ignores the rest, and so does this page, with a note when it happens.

## Hash

**Hash** makes a new hash of the password with a random 16-byte salt, so the result differs every time. The defaults follow OWASP: argon2id with m=19456 (19 MiB), t=2, p=1; bcrypt cost 12; scrypt with ln=17, r=8, p=1. To change them, type them in **Settings**: \`m=65536,t=3,p=4\` for argon2id, \`12\` for bcrypt, \`ln=15,r=8,p=1\` for scrypt.

These functions are slow on purpose, so the page waits for Run. A high bcrypt cost or a large argon2 memory setting can take several seconds; Cancel stops it. Memory above 1 GiB is refused because the tab may not get it.

The password is never saved or put in a share link. Hashing runs in WebAssembly (hash-wasm) in a worker in this tab.`,
});
