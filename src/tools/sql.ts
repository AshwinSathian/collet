import { defineTool } from "../core/tool";

export default defineTool({
  id: "sql",
  name: "SQL playground",
  group: "data",
  title: "SQL playground: query CSV, JSON and SQLite files",
  description: "Query CSV, JSON, JSONL and SQLite files with SQL in your browser. Each file becomes a table; results export as CSV or JSON. Runs SQLite 3.55 in WebAssembly.",
  blurb: "Query CSV, JSON or a .sqlite file with SQLite",
  aliases: ["sqlite online", "sql online", "query csv", "csv sql", "json sql", "sqlite viewer", "sqlite browser", "db browser", "run sql", "sql fiddle"],
  kind: "bench",
  modes: [{ id: "run", label: "Run", op: "sql.run", cost: "run" }],
  options: [],
  sample: "id,customer,total,placed\n1,Ada,120.50,2024-01-03\n2,Grace,18.00,2024-01-04\n3,Ada,64.25,2024-01-09\n4,Linus,240.00,2024-01-11\n5,Grace,33.10,\n",
  check: "184.75",
  accept: ".csv,.tsv,.json,.jsonl,.ndjson,.sqlite,.sqlite3,.db",
  related: ["convert", "json-viewer", "jq", "format", "json"],
  prose: `Drop CSV, TSV, JSON, JSONL or SQLite files on the left, or paste CSV or JSON, write a query on the right and press **Run** or Ctrl+Enter (⌘+Enter on a Mac). The engine is SQLite 3.55 compiled to WebAssembly.

## How files become tables

Each file becomes a table named after the file: \`orders.csv\` is \`orders\`, \`Sales 2024.json\` is \`Sales_2024\`. Pasted data is the table named in **Table name**. After a run, the left side lists every table with its row count; open one to see its columns, and its **Query** button starts a query on it.

- **CSV and TSV**: the first row is the header. A column whose values are all integers is typed \`INTEGER\`, all numbers \`REAL\`, anything else \`TEXT\`. Empty cells are \`NULL\`.
- **JSON**: an array of objects gives one column per key. Nested objects and arrays are stored as JSON text, so \`json_extract(tags, '$[0]')\` and \`json_each\` work on them. \`true\` and \`false\` become 1 and 0. Integers up to 64 bits are kept exactly. **JSONL** works the same, one object per line.
- **SQLite files** (\`.sqlite\`, \`.db\`): the first one opens as the main database. Further ones are attached under their file names, as in \`SELECT * FROM other.users\`.

## Each run starts fresh

Every run builds a new in-memory database from your files, then runs the query; the status line shows the two times apart. \`CREATE\`, \`INSERT\` and \`UPDATE\` work within one run; put them before the \`SELECT\` in the same query box.

## Results

The result of the last statement that returns rows is shown, up to the first 1,000 rows. **Save CSV** and **Save JSON** export every row. Errors give the line and column in the query, and **Go to error** selects that spot.`,
});
