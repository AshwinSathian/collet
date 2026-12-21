import { defineTool } from "../core/tool";

export default defineTool({
  id: "format",
  name: "Code format",
  group: "code",
  title: "Code formatter: JavaScript, TypeScript, CSS, HTML, SQL and more",
  description: "Format JavaScript, TypeScript, CSS, HTML, Markdown, YAML and GraphQL with Prettier 3, and SQL in 20 dialects, in your browser. Errors give line and column.",
  blurb: "Prettier for JS, TS, CSS, HTML, Markdown, YAML, GraphQL; SQL by dialect",
  aliases: ["prettier", "beautify", "beautifier", "pretty print", "js formatter", "css formatter", "html formatter", "sql formatter", "typescript formatter", "markdown formatter", "graphql formatter"],
  kind: "op",
  modes: [{ id: "format", label: "Format", op: "format.format" }],
  options: [
    { id: "lang", label: "Language", type: "select", default: "js", remember: true, choices: [["js", "JavaScript"], ["ts", "TypeScript"], ["json", "JSON"], ["css", "CSS"], ["scss", "SCSS"], ["less", "Less"], ["html", "HTML"], ["vue", "Vue"], ["markdown", "Markdown"], ["yaml", "YAML"], ["graphql", "GraphQL"], ["sql", "SQL"]] },
    { id: "width", label: "Print width", type: "number", default: 80, min: 20, max: 320, step: 10, remember: true },
    { id: "indent", label: "Indent", type: "select", choices: [["2", "2 spaces"], ["4", "4 spaces"], ["tab", "Tab"]], default: "2", remember: true },
    { id: "semi", label: "Semicolons", type: "toggle", default: true, remember: true },
    { id: "single", label: "Single quotes", type: "toggle", default: false, remember: true },
    { id: "dialect", label: "SQL dialect", type: "select", default: "sql", remember: true, when: { lang: ["sql"] }, choices: [["sql", "Standard SQL"], ["postgresql", "PostgreSQL"], ["mysql", "MySQL"], ["mariadb", "MariaDB"], ["sqlite", "SQLite"], ["transactsql", "SQL Server (T-SQL)"], ["plsql", "Oracle PL/SQL"], ["bigquery", "BigQuery"], ["snowflake", "Snowflake"], ["redshift", "Redshift"], ["duckdb", "DuckDB"], ["clickhouse", "ClickHouse"], ["spark", "Spark"], ["hive", "Hive"], ["trino", "Trino / Presto"], ["db2", "Db2"], ["db2i", "Db2 for i"], ["singlestoredb", "SingleStore"], ["tidb", "TiDB"], ["n1ql", "N1QL"]] },
  ],
  sample: `const total=(items,{tax=0.2,discount}={})=>{let sum=items.reduce((s,{price,qty})=>s+price*qty,0)
if(discount) sum-=discount;return Math.round(sum*(1+tax)*100)/100}
export default total`,
  check: "const total = (items, { tax = 0.2, discount } = {}) => {",
  inLang: "js",
  inputLabel: "Code",
  accept: ".js,.mjs,.cjs,.jsx,.ts,.tsx,.json,.css,.scss,.less,.html,.htm,.vue,.md,.markdown,.yaml,.yml,.graphql,.gql,.sql,text/plain",
  related: ["json", "diff", "convert", "escape", "text"],
  prose: `Choose the language under **Language** and paste code; the formatted version appears as you type. The choice is remembered, because Prettier does not guess a language from content and a wrong guess would mangle the code.

## Languages

JavaScript, TypeScript, JSON, CSS, SCSS, Less, HTML, Vue, Markdown, YAML and GraphQL go through Prettier 3, the formatter most projects already run in CI, so the output matches what \`prettier --write\` gives with the same options. Each language's parser loads the first time you use it. HTML also formats the CSS and JavaScript inside \`<style>\` and \`<script>\`.

SQL goes through sql-formatter, which knows the keywords and quoting of each dialect under **SQL dialect**: PostgreSQL's \`$$\` strings, MySQL's backticks, T-SQL's square brackets and so on. Keywords are written in upper case.

## Options

**Print width**, **Indent**, **Semicolons** and **Single quotes** are Prettier's \`printWidth\`, \`tabWidth\`/\`useTabs\`, \`semi\` and \`singleQuote\`. Semicolons and quotes change only JavaScript and TypeScript. For SQL, print width sets how long a parenthesised expression may be before it is split across lines.

A project's \`.prettierrc\` is not read; set the options here to match it.

## Errors

Code that does not parse is not formatted. The error names the line and column Prettier or sql-formatter stopped at, and **Go to error** selects that spot. If the code is fine, check that the right language is chosen: TypeScript type annotations, for example, are a syntax error in JavaScript.`,
});
