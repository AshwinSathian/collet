import { defineTool } from "../core/tool";

export default defineTool({
  id: "uuid",
  name: "ID generator",
  group: "time",
  title: "UUID, ULID and NanoID generator and decoder",
  description: "Generate UUID v4, v7 and v5, ULID and NanoID. Paste any ID to see its kind, version and the time inside a v1, v6, v7, ULID or Snowflake.",
  blurb: "UUID v4, v7, v5, ULID, NanoID; decode any pasted ID",
  aliases: ["uuid generator", "guid generator", "uuid v4", "uuid v7", "uuidv7", "uuid v5", "ulid", "nanoid", "snowflake id", "discord snowflake", "twitter snowflake", "decode uuid", "uuid timestamp", "objectid", "guid"],
  kind: "op",
  modes: [
    { id: "generate", label: "Generate", op: "uuid.generate", noInput: true },
    { id: "inspect", label: "Inspect", op: "uuid.inspect" },
  ],
  options: [
    { id: "kind", label: "Kind", type: "select", default: "v4", remember: true, when: { mode: ["generate"] }, choices: [["v4", "UUID v4 (random)"], ["v7", "UUID v7 (time-ordered)"], ["v5", "UUID v5 (from a name)"], ["ulid", "ULID"], ["nanoid", "NanoID"]] },
    { id: "count", label: "Count", type: "number", default: 1, min: 1, max: 1000, remember: true, when: { mode: ["generate"] } },
    { id: "upper", label: "Upper case", type: "toggle", default: false, remember: true, when: { mode: ["generate"] } },
    { id: "namespace", label: "v5 namespace", type: "text", default: "dns", placeholder: "dns, url, oid, x500 or a UUID", when: { mode: ["generate"] } },
    { id: "name", label: "v5 name", type: "text", default: "", placeholder: "example.com", when: { mode: ["generate"] } },
    { id: "size", label: "NanoID length", type: "number", default: 21, min: 2, max: 256, remember: true, when: { mode: ["generate"] } },
    { id: "alphabet", label: "NanoID alphabet", type: "text", default: "", placeholder: "A-Z a-z 0-9 _ -", when: { mode: ["generate"] } },
    { id: "epoch", label: "Snowflake epoch", type: "select", default: "twitter", remember: true, choices: [["twitter", "Twitter (X)"], ["discord", "Discord"], ["unix", "Unix 1970"]] },
  ],
  inputLabel: "ID to decode",
  sample: "017F22E2-79B0-7CC3-98C4-DC0C0C07398F",
  check: "UUID version 7",
  related: ["time", "random", "hash", "number"],
  prose: `**Generate** makes IDs as soon as the page opens; change **Kind** or **Count** and a new batch appears. Paste an ID into the input, in either mode, and the tool decodes it instead.

## Which kind to use

UUID v4 is 122 random bits and the usual default. UUID v7 starts with a 48-bit Unix millisecond time, so new rows land at the end of a database index instead of at random places; RFC 9562 recommends it over v1 and v6. Within one millisecond the generator counts the random part up, so a batch sorts in the order it was made. ULID has the same layout written in 26 Crockford Base32 characters. UUID v5 is not random: it is the SHA-1 of a namespace and a name, so \`dns\` and \`example.com\` always give the same UUID. NanoID is random text of any length from any alphabet; the status line shows how many bits of randomness it has.

Randomness comes from \`crypto.getRandomValues\`.

## Decoding

The tool recognises UUIDs (with or without hyphens, braces or \`urn:uuid:\`), ULIDs, Snowflakes, MongoDB ObjectIds and the NanoID shape. For a UUID it reports the version and variant bits, the time inside v1, v6 and v7 (v1 and v6 count 100-nanosecond steps from 15 October 1582), and the clock sequence and node of v1. A ULID gives its time and its UUID form; an ObjectId its creation second.

A Snowflake does not say which service made it. Twitter, Discord and others use the same 64-bit layout with different starting dates, so pick **Snowflake epoch** to match the source. Paste several IDs, one per line, to decode them all.`,
});
