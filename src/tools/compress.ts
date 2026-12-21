import { defineTool } from "../core/tool";

export default defineTool({
  id: "compress",
  name: "gzip, deflate, brotli, zstd",
  group: "encode",
  title: "gzip, deflate, brotli and zstd compressor and decompressor",
  description: "Compress or decompress text and files with gzip, zlib deflate, raw deflate, brotli or zstd, see the ratio, and paste gzip as Base64.",
  blurb: "Compress and decompress with gzip, deflate, brotli or zstd",
  aliases: ["gzip", "gunzip", "deflate", "inflate", "zlib", "brotli", "zstd", "zstandard", "decompress", "compress", "ungzip", "compression ratio", ".gz", ".br", ".zst"],
  kind: "op",
  modes: [
    { id: "compress", label: "Compress", op: "compress.compressFile" },
    { id: "decompress", label: "Decompress", op: "compress.decompressFile" },
  ],
  options: [
    { id: "algo", label: "Format", type: "select", choices: [["gzip", "gzip"], ["deflate", "deflate (zlib)"], ["deflate-raw", "deflate (raw)"], ["brotli", "brotli"], ["zstd", "zstd"]], default: "gzip", remember: true, when: { mode: ["compress"] } },
    { id: "from", label: "Format", type: "select", choices: [["auto", "Auto (gzip, zstd, zlib)"], ["gzip", "gzip"], ["deflate", "deflate (zlib)"], ["deflate-raw", "deflate (raw)"], ["brotli", "brotli"], ["zstd", "zstd"]], default: "auto", remember: true, when: { mode: ["decompress"] } },
    { id: "level", label: "Level", type: "select", choices: [["fast", "Fast"], ["default", "Default"], ["best", "Best"]], default: "default", remember: true, when: { mode: ["compress"] } },
    { id: "output", label: "Output", type: "select", choices: [["bytes", "File"], ["base64", "Base64 text"]], default: "bytes", remember: true, when: { mode: ["compress"] } },
  ],
  sample: '{"level":"info","msg":"request served","path":"/api/items","status":200}\n'.repeat(20),
  check: "1f 8b 08",
  accept: "",
  related: ["base64", "bytes", "hash", "json", "har"],
  prose: `**Compress** packs text or a file with the format you choose and shows the sizes and the ratio. **Decompress** unpacks it. Open a \`.gz\`, \`.zst\` or \`.br\` file, or paste compressed data as Base64, which is how it usually turns up in logs and JSON: text made only of Base64 characters is decoded first, and the output says so.

## Formats

- **gzip** and **deflate** use the browser's own \`CompressionStream\`, which streams, so file size is limited only by memory for the result (512 MB). **deflate (zlib)** has a two-byte header and a checksum; **deflate (raw)** has neither, as inside ZIP files and some HTTP servers.
- **brotli** and **zstd** run in WebAssembly, loaded the first time you use them. They work on the whole input in memory, so input and output are each limited to 64 MB here.

**Auto** recognises gzip, zstd and zlib by their first bytes. Brotli and raw deflate have no header, so choose them by hand.

## Levels

**Fast**, **Default** and **Best** set brotli quality 1, 6 or 11 and zstd level 1, 3 or 19. The browser's gzip and deflate have no level setting, so all three give the same output for them.

## The result

Decompressed bytes that are UTF-8 text are shown as text. A recognised file type, such as a PNG or a PDF inside a gzip, is named and saved with its extension. Compressed output is binary, shown as a hex preview; use **Save**, or choose **Base64 text** under **Output** to copy it into JSON or a terminal.

Damaged or cut-off data is reported as such, and if the bytes look like a different format than the one chosen, the error names it. Decompression stops at the size limit instead of filling memory, which also stops a zip bomb.`,
});
