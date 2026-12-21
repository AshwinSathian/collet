import { describe, expect, it } from "vitest";
import { inferSchema, ops } from "../../src/ops/json-schema";
import tool from "../../src/tools/json-schema";

const ctx = { signal: new AbortController().signal, progress() {} };
const validate = (doc: string, schema: string, draft = "auto") => ops.validate.run(doc, { schema, draft, mode: "validate" }, ctx);

describe("json-schema.validate", () => {
  it("runs the sample and points at the failing path and line", async () => {
    const r = await validate(tool.sample, tool.secondInput!.sample!);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.out).toContain(tool.check);
      expect(r.out).toContain("minimum: 0 is less than 1.");
      expect(r.out).toMatch(/^Invalid: 1 error \(draft 2020-12, from \$schema\)\./);
    }
  });

  it("lists leaf errors, not the wrappers above them", async () => {
    const schema = '{"type":"object","properties":{"tags":{"type":"array","items":{"type":"string"}},"email":{"type":"string","format":"email"}}}';
    const r = await validate('{\n"tags": ["a", 2],\n"email": "nope"\n}', schema);
    expect(r.ok && r.out).toContain("/tags/1  (line 2)\n  type:");
    expect(r.ok && r.out).toContain("/email  (line 3)\n  format:");
    expect(r.ok && r.out).not.toContain("does not match schema");
  });

  it("reports a valid document", async () => {
    const r = await validate('{"a":"Zoë 😀"}', '{"properties":{"a":{"type":"string","maxLength":5}}}');
    expect(r.ok && r.out).toBe("Valid: the document matches the schema (draft 2020-12, the default).");
  });

  it("follows the chosen draft and notes a mismatch", async () => {
    const schema = '{"$schema":"http://json-schema.org/draft-04/schema#","properties":{"n":{"type":"number","maximum":5,"exclusiveMaximum":true}}}';
    const four = await validate('{"n":5}', schema);
    expect(four.ok && four.out).toMatch(/^Invalid.*draft 4, from \$schema/);
    const other = await validate('{"n":5}', '{"$schema":"http://json-schema.org/draft-07/schema#"}', "2020-12");
    expect(other.ok && other.notes?.[0]).toMatch(/declares draft 7/);
  });

  it("resolves local $refs", async () => {
    const schema = '{"$defs":{"pos":{"type":"integer","minimum":1}},"type":"array","items":{"$ref":"#/$defs/pos"}}';
    const r = await validate("[1, 0]", schema);
    expect(r.ok && r.out).toContain("/1  (line 1)");
  });

  it("reports bad JSON in the document with a position and in the schema in the message", async () => {
    const d = await validate('{"a":}', "{}");
    expect(!d.ok && d.error).toMatchObject({ line: 1, column: 6 });
    const s = await validate("{}", '{\n"type": object}');
    expect(!s.ok && s.error.message).toMatch(/^Schema, line 2, column 9: /);
    expect(!s.ok && s.error.line).toBeUndefined();
    const empty = await validate("{}", "");
    expect(!empty.ok && empty.error.message).toBe("The schema is empty");
    const arr = await validate("{}", "[]");
    expect(!arr.ok && arr.error.message).toMatch(/must be a JSON object/);
  });
});

describe("json-schema.infer", () => {
  it("merges array samples, marks required keys and formats", () => {
    const s = inferSchema([
      { id: 1, email: "a@b.co", at: "2024-01-02T03:04:05Z", tag: null, price: 2 },
      { id: 2, email: "c@d.org", at: "2024-02-02T03:04:05+05:30", tag: "x", price: 2.5, extra: [1] },
    ]);
    expect(s).toEqual({
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "integer" },
          email: { type: "string", format: "email" },
          at: { type: "string", format: "date-time" },
          tag: { type: ["null", "string"] },
          price: { type: "number" },
          extra: { type: "array", items: { type: "integer" } },
        },
        required: ["id", "email", "at", "tag", "price"],
      },
    });
  });

  it("adds no format when one sample differs", () => {
    expect(inferSchema(["a@b.co", "not an email"])).toMatchObject({ items: { type: "string" } });
    expect((inferSchema(["a@b.co", "x"]) as { items: object }).items).not.toHaveProperty("format");
    expect(inferSchema(["123e4567-e89b-12d3-a456-426614174000"])).toMatchObject({ items: { format: "uuid" } });
    expect(inferSchema("https://example.com/a")).toMatchObject({ format: "uri" });
  });

  it("produces a schema the validator accepts for its own input", async () => {
    const doc = '{"users":[{"name":"Zoë","id":12345678901234567890}]}';
    const r = await ops.infer.run(doc, {}, ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(JSON.parse(r.out as string).properties.users.items.properties.id).toEqual({ type: "integer" });
      const v = await validate(doc, r.out as string);
      expect(v.ok && v.out).toMatch(/^Valid/);
    }
  });

  it("refuses empty input", async () => {
    const r = await ops.infer.run(" ", {}, ctx);
    expect(!r.ok && r.error.message).toBe("The document is empty");
  });
});
