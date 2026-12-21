import { defineTool } from "../core/tool";

export default defineTool({
  id: "random",
  name: "Random generator",
  group: "crypto",
  title: "Random password, token and bytes generator",
  description: "Random passwords, tokens and bytes from crypto.getRandomValues, with the entropy in bits for the alphabet and length you choose.",
  blurb: "Passwords, tokens and bytes, with entropy in bits",
  aliases: ["password generator", "random password", "random string", "token generator", "api key generator", "random hex", "random bytes", "secret generator", "strong password"],
  kind: "op",
  modes: [
    { id: "password", label: "Password", op: "random.password", noInput: true },
    { id: "token", label: "Token", op: "random.token", noInput: true },
  ],
  options: [
    { id: "length", label: "Length", type: "number", default: 20, min: 1, max: 4096, remember: true, when: { mode: ["password"] } },
    { id: "lower", label: "a–z", type: "toggle", default: true, remember: true, when: { mode: ["password"] } },
    { id: "upper", label: "A–Z", type: "toggle", default: true, remember: true, when: { mode: ["password"] } },
    { id: "digits", label: "0–9", type: "toggle", default: true, remember: true, when: { mode: ["password"] } },
    { id: "symbols", label: "Symbols", type: "toggle", default: true, remember: true, when: { mode: ["password"] } },
    { id: "lookalike", label: "No look-alikes", type: "toggle", default: false, remember: true, when: { mode: ["password"] } },
    { id: "bytes", label: "Bytes", type: "number", default: 32, min: 1, max: 4096, remember: true, when: { mode: ["token"] } },
    { id: "encoding", label: "As", type: "select", choices: [["hex", "Hex"], ["base64url", "Base64url"], ["base64", "Base64"], ["base32", "Base32"]], default: "hex", remember: true, when: { mode: ["token"] } },
    { id: "count", label: "How many", type: "number", default: 5, min: 1, max: 1000, remember: true },
  ],
  sample: "01",
  check: "0",
  inputLabel: "Own characters (optional)",
  related: ["password-hash", "hash", "keys", "uuid"],
  prose: `Passwords and tokens appear as soon as the page opens, and change whenever you change an option. Every value comes from the browser's \`crypto.getRandomValues\`, inside a worker in this tab.

## Passwords

Pick the character sets and the length. **No look-alikes** removes \`I l 1 O 0 o |\`, for passwords someone has to read aloud or type from paper. The symbol set leaves out quotes, the backslash, the backtick and space, because they break shell commands, JSON and YAML strings.

To use your own alphabet, type its characters in the input on the left; each distinct character counts once and the option toggles are ignored. The sample, \`01\`, makes binary strings.

Each character is drawn with rejection sampling: a random 32-bit number that would make some characters more likely than others is thrown away and drawn again. A plain \`random % alphabet\` would not do this, and its bias, while small, is avoidable.

## Entropy

The status line shows the entropy of each value: length × log2(alphabet size), in bits. It measures how many guesses an attacker needs on average if they know exactly how the password was made, which is the honest assumption. As a guide, under 64 bits can be guessed offline; 80 or more is strong for a login; 128 bits is beyond any brute force.

## Tokens

**Token** gives raw random bytes as hex, Base64url, Base64 or Base32 (RFC 4648, no padding). 32 bytes is 256 bits, enough for session IDs, API keys and signing secrets, including an HS256 JWT secret.

Nothing is stored or sent anywhere. Copy what you need: the next change to an option replaces it.`,
});
