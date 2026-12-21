import type { Op } from "../core/types";
import { ok } from "../core/types";

export const ops: Record<string, Op> = {
  jq: {
    label: "jq", in: "text", out: "text", cost: "run",
    async run(input) {
      const { loadJq } = await import("jq-wasm");
      const jq = await loadJq();
      return ok(JSON.stringify(jq.json(JSON.parse(String(input)), ".a")));
    },
  },
  prettier: {
    label: "prettier", in: "text", out: "text", cost: "run",
    async run(input) {
      const prettier = await import("prettier/standalone");
      const babel = await import("prettier/plugins/babel");
      const estree = await import("prettier/plugins/estree");
      return ok(await prettier.format(String(input), { parser: "babel", plugins: [babel, estree] }));
    },
  },
  sqlite: {
    label: "sqlite", in: "text", out: "text", cost: "run",
    async run(input) {
      const init = (await import("@sqlite.org/sqlite-wasm")).default;
      const sqlite3 = await init();
      const db = new sqlite3.oo1.DB(":memory:");
      const rows = db.exec({ sql: String(input), returnValue: "resultRows", rowMode: "array" });
      db.close();
      return ok(JSON.stringify(rows));
    },
  },
};
