import type { Lang } from "./types";

export type GroupId = "data" | "encode" | "web" | "crypto" | "time" | "text" | "code" | "numbers";

export const GROUPS: { id: GroupId; name: string }[] = [
  { id: "data", name: "JSON and data" },
  { id: "encode", name: "Encode and decode" },
  { id: "web", name: "Web and HTTP" },
  { id: "crypto", name: "Crypto and security" },
  { id: "time", name: "IDs and time" },
  { id: "text", name: "Text" },
  { id: "code", name: "Code" },
  { id: "numbers", name: "Numbers, network, colour" },
];

export interface Control {
  id: string;
  label: string;
  type: "select" | "toggle" | "number" | "text" | "textarea";
  choices?: [value: string, label: string][];
  default: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  /** Never stored, never put in a share link. */
  secret?: boolean;
  /** Remembered between visits. Only for select, toggle and number. */
  remember?: boolean;
  /** Shown only while each named field has one of the listed values; "mode" names the mode. */
  when?: Record<string, string[]>;
  /** One line explaining the option, shown as its description. */
  help?: string;
  placeholder?: string;
}

export interface Mode {
  id: string;
  label: string;
  /** Op id, `<module>.<key>`. */
  op: string;
  /** "run" waits for the Run button instead of updating as you type. */
  cost?: "live" | "run";
  /** The op makes something from options alone (a generator), so it runs with empty input. */
  noInput?: boolean;
}

export interface Tool {
  id: string;
  name: string;
  group: GroupId;
  /** Page title before " | Collet". */
  title: string;
  /** Meta description, at most 160 characters. */
  description: string;
  /** One line for lists and the palette. */
  blurb: string;
  aliases: string[];
  kind: "op" | "bench";
  modes: Mode[];
  options: Control[];
  /** For a bench tool: the modes and options it offers as a pipeline step, since its view holds settings the form does not. */
  pipe?: { modes: Mode[]; options: Control[] };
  /** Sample input. */
  sample: string;
  /** Text the output of `sample` with default options must contain. */
  check: string;
  inLang?: Lang;
  /** Reference prose, Markdown. 150 to 300 words. */
  prose: string;
  related: string[];
  /** File input accept attribute; absent means text only. */
  accept?: string;
  /** Label for the input pane. */
  inputLabel?: string;
  /** Label for the second text input, for tools that compare or validate against something. */
  /** `when` shows it only for some modes or option values; `below` puts it under the main input, for when the main input comes first. */
  secondInput?: { id: string; label: string; secret?: boolean; placeholder?: string; sample?: string; when?: Record<string, string[]>; below?: boolean };
}

export const defineTool = (t: Tool) => t;

/** Whether a control applies, given the current mode and option values. */
export const applies = (c: Pick<Control, "when">, values: Record<string, unknown>) =>
  Object.entries(c.when ?? {}).every(([k, vs]) => vs.includes(String(values[k])));
