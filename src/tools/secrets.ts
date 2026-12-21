import { defineTool } from "../core/tool";

// Assembled at load time so no literal in the repository looks like a live credential.
const SAMPLE = [
  "# .env pasted from a support ticket",
  "NODE_ENV=production",
  `AWS_ACCESS_KEY_ID=${["AKIA", "IOSFODNN7", "EXAMPLE"].join("")}`,
  `DATABASE_URL=postgres://app:${["hunter2", "Xq9"].join("")}@db.internal:5432/app`,
  `GITHUB_TOKEN=${["ghp", "R8mZ2kQ7vT1xW4nB6cY9pL3sD5fH0jA2gE7u"].join("_")}`,
  "LOG_LEVEL=debug",
].join("\n");

export default defineTool({
  id: "secrets",
  name: "Secret scanner",
  group: "crypto",
  title: "Secret scanner and redactor for logs, .env files and configs",
  description: "Find API keys, tokens, private keys and passwords in a log, .env file or config, see where each one is, and get a redacted copy to share.",
  blurb: "Find keys and tokens in pasted text and redact them",
  aliases: ["secret scanner", "redact", "credential scanner", "api key finder", "sanitize logs", "remove secrets", "env file", "leaked key", "gitleaks", "trufflehog"],
  kind: "op",
  modes: [
    { id: "scan", label: "Find", op: "secrets.scan" },
    { id: "redact", label: "Redact", op: "secrets.redact" },
  ],
  options: [],
  sample: SAMPLE,
  check: "AWS access key ID",
  inputLabel: "Text to scan",
  accept: ".env,.log,.txt,.json,.yaml,.yml,.toml,.ini,.conf,.cfg,text/plain",
  related: ["har", "jwt", "random", "hash"],
  prose: `Paste a log, a \`.env\` file, a config or a stack trace. **Find** lists each match with its line and column, what it looks like, and only its first and last few characters, so the list does not repeat the secret. **Redact** returns the same text with each match replaced by a marker such as \`[REDACTED GitHub token]\`, ready to paste into a ticket or a chat.

## What it looks for

A short list of rules, each a regular expression:

- private keys in PEM form;
- AWS access key IDs and secret keys, GitHub, GitLab, Slack, Stripe, Google, npm, OpenAI and Anthropic API keys;
- JSON Web Tokens and \`Authorization: Bearer\` or \`Basic\` headers;
- passwords inside URLs (\`postgres://user:password@host\`);
- values assigned to names like \`password\`, \`secret\`, \`token\` or \`api_key\`, when the value looks random enough (a short entropy test skips \`password=changeme\`).

## What it misses

The rules are short and will miss things. A credential with no fixed prefix and no telling name next to it looks like any other string: a custom service's API key, a password in a free-text log line, a key split over two lines. A clean result means none of these rules matched, nothing more. Read the redacted text before you share it.

## If you find a real one

Removing a credential from the text you share does not undo a leak: if it has already been posted, committed or logged elsewhere, revoke or rotate it at the provider.

Scanning runs in a worker in this tab; the text is not sent anywhere.`,
});
