import { defineTool } from "../core/tool";

export default defineTool({
  id: "time",
  name: "Timestamp converter",
  group: "time",
  title: "Unix timestamp and time zone converter",
  description: "Convert Unix time in seconds, ms, µs or ns, ISO 8601 and RFC 2822 to UTC, your local time and any IANA zone, with the next daylight-saving change.",
  blurb: "Epoch, ISO 8601 and RFC 2822 in any zone, with DST changes",
  aliases: ["unix timestamp", "epoch converter", "epoch time", "unix time", "timestamp to date", "date to timestamp", "iso 8601", "rfc 2822", "rfc 3339", "time zone converter", "timezone", "utc", "milliseconds to date", "daylight saving"],
  kind: "op",
  modes: [{ id: "convert", label: "Convert", op: "time.convert", noInput: true }],
  options: [
    { id: "zones", label: "Zones", type: "text", default: "America/New_York, Europe/London, Asia/Kolkata, Australia/Sydney", placeholder: "Europe/Berlin, Asia/Tokyo" },
    { id: "unit", label: "Unit", type: "select", default: "auto", remember: true, choices: [["auto", "Auto (by digit count)"], ["s", "Seconds"], ["ms", "Milliseconds"], ["us", "Microseconds"], ["ns", "Nanoseconds"]] },
    { id: "naive", label: "Without an offset", type: "select", default: "utc", remember: true, choices: [["utc", "Read as UTC"], ["local", "Read as local time"]] },
  ],
  inputLabel: "Timestamp or date",
  sample: "1766400000",
  check: "2025-12-22T10:40:00Z",
  related: ["cron", "uuid", "jwt", "number"],
  prose: `Leave the input empty to see the current time. Paste a Unix timestamp, an ISO 8601 date or an RFC 2822 date (the form in email headers and HTTP \`Date\`), and it is shown as every common form and in each zone you list under **Zones**.

## How the unit is chosen

A bare number is read by its digit count: up to 11 digits as seconds, 12 to 14 as milliseconds, 15 to 17 as microseconds, 18 or more as nanoseconds. Two counts can mean two things. An 11-digit number is seconds after the year 2286, or milliseconds in 1970 to 1973; a 12-digit number is milliseconds in 1973 to 2001, or seconds after the year 5000. The tool says when it made one of those choices, and **Unit** overrides it. A fraction (\`1766400000.5\`) is kept to the nanosecond.

## Zones and daylight saving

Zones are IANA names such as \`Europe/London\`; the tool checks each against your browser's time zone data and suggests a name when one is close. Each zone shows its wall-clock time, abbreviation where one exists, its offset from UTC, and the next daylight-saving change after the time shown: the date, the wall-clock jump and its size. Zones that no longer change clocks, such as \`Asia/Kolkata\`, say so.

## Dates without an offset

\`2026-12-22T10:00\` names a wall-clock time but not a moment. It is read as UTC unless you set **Without an offset** to local time. Add \`Z\`, an offset such as \`+05:30\`, or a zone in brackets (\`2026-11-01T01:30-04:00[America/New_York]\`) to say which moment you mean.

Dates use the Temporal API, from your browser or from a polyfill loaded only when the browser lacks it.`,
});
