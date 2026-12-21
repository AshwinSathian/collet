import { defineTool } from "../core/tool";

export default defineTool({
  id: "hash",
  name: "Hash",
  group: "crypto",
  title: "Hash generator and checker: MD5, SHA-256, SHA-3, BLAKE3, HMAC",
  description: "Every digest at once for text or a file of any size: MD5, SHA-1, SHA-2, SHA-3 and BLAKE3, plus HMAC. Paste an expected digest to see which algorithm matches.",
  blurb: "MD5, SHA-1, SHA-2, SHA-3, BLAKE3 and HMAC at once, for text or files",
  aliases: ["md5", "sha1", "sha256", "sha-256", "sha512", "sha3", "blake3", "hmac", "checksum", "file hash", "digest", "verify checksum", "sha256sum", "md5sum"],
  kind: "op",
  modes: [
    { id: "digest", label: "Hash", op: "hash.digestFile" },
    { id: "hmac", label: "HMAC", op: "hash.hmacFile" },
  ],
  options: [
    { id: "enc", label: "Output", type: "select", choices: [["hex", "hex"], ["HEX", "HEX"], ["base64", "Base64"]], default: "hex", remember: true },
    { id: "key", label: "Key", type: "text", default: "", secret: true, placeholder: "HMAC key", when: { mode: ["hmac"] } },
    { id: "keyEnc", label: "Key is", type: "select", choices: [["text", "Text"], ["hex", "Hex"], ["base64", "Base64"]], default: "text", remember: true, when: { mode: ["hmac"] } },
  ],
  secondInput: { id: "expected", label: "Expected digest (optional)", placeholder: "Paste a digest to see which algorithm it matches" },
  sample: "abc",
  check: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  accept: "",
  related: ["password-hash", "random", "bytes", "jwt"],
  prose: `Type or paste text and every digest appears at once: MD5, SHA-1, SHA-256, SHA-384, SHA-512, SHA3-256, SHA3-512 and BLAKE3. Text is hashed as UTF-8. **Open file** hashes the file's bytes exactly as they are on disk, a 4 MB chunk at a time, so a file of several gigabytes works without being loaded whole; the status line shows progress.

## Which algorithm is this?

Paste a digest into **Expected digest** and the status line names the algorithm that produced it, or says that none did. Case does not matter, and these forms are understood: plain hex, Base64 and Base64url, \`sha256sum\` output (\`digest  filename\`), \`openssl dgst\` output (\`SHA256(file)= digest\`), a \`sha256:\` prefix and a Subresource Integrity value such as \`sha384-…\`.

When nothing matches, the usual cause is different bytes, not a different algorithm: a trailing newline (\`echo\` adds one, \`printf\` does not), Windows line endings, or hashing a file's text instead of its bytes. The page warns when your text ends with a newline.

## HMAC

**HMAC** keys every algorithm except BLAKE3, which has its own keyed mode instead. The key can be text, hex or Base64. It is never saved or put in a share link.

## Choosing an algorithm

MD5 and SHA-1 are broken for collision resistance. Use them only to compare with a published checksum, never to protect anything new. SHA-256 is the usual choice; BLAKE3 is faster for large files. None of these is suitable for storing passwords; use the password hash tool for that.

The digests come from hash-wasm, compiled to WebAssembly, running in a worker in this tab.`,
});
