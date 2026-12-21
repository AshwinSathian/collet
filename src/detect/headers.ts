import type { Detector } from "./types";

const KNOWN = new Set(
  "accept accept-encoding accept-language accept-ranges access-control-allow-origin age authorization cache-control connection content-encoding content-length content-security-policy content-type cookie date etag expires host last-modified location origin pragma referer referrer-policy server set-cookie strict-transport-security transfer-encoding user-agent vary via x-content-type-options x-frame-options x-powered-by alt-svc cf-ray permissions-policy".split(" "),
);
const LINE = /^:?[!#$%&'*+.^_`|~0-9A-Za-z-]+:\s?\S?/;

export const detectors: Detector[] = [
  {
    id: "headers",
    tool: "headers",
    test(s) {
      const lines = s.split(/\r?\n/, 200);
      const end = lines.findIndex((l) => !l.trim());
      const head = end < 0 ? lines : lines.slice(0, end);
      const status = /^HTTP\/\d(?:\.\d)?\s+(\d{3})\b(.*)$/i.exec(head[0]);
      const request = /^([A-Z]+)\s+\S+\s+HTTP\/\d(?:\.\d)?$/.exec(head[0]);
      const rest = status || request ? head.slice(1) : head;
      const fields = rest.filter((l) => LINE.test(l));
      if (!fields.length || fields.length < rest.length * 0.8) return null;
      const n = `${fields.length} header${fields.length > 1 ? "s" : ""}`;
      if (status) return { summary: `HTTP response headers, ${status[1]}${status[2].trim() ? " " + status[2].trim() : ""}, ${n}`, certain: true };
      if (request) return { summary: `HTTP request headers, ${request[1]}, ${n}`, certain: true };
      const known = fields.filter((l) => KNOWN.has(l.slice(0, l.indexOf(":", 1)).toLowerCase())).length;
      return known >= 3 ? { summary: `HTTP headers, ${n}`, certain: true } : null;
    },
  },
];
