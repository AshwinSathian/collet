import { defineTool } from "../core/tool";

export default defineTool({
  id: "cron",
  name: "Cron explainer",
  group: "time",
  title: "Cron expression explainer with next run times",
  description: "Read a cron expression in plain English and see its next 10 runs in any time zone. 5-field, 6-field, Quartz and AWS. Daylight-saving gaps are marked.",
  blurb: "Plain-language cron with next runs, zones and DST marks",
  aliases: ["crontab", "cron expression", "crontab guru", "cron parser", "cron schedule", "quartz cron", "aws cron", "eventbridge cron", "cron next run", "every 5 minutes cron", "cron timezone", "spring cron"],
  kind: "bench",
  modes: [{ id: "explain", label: "Explain", op: "cron.explain" }],
  options: [
    { id: "dialect", label: "Dialect", type: "select", default: "auto", remember: true, choices: [["auto", "Detect"], ["unix", "5-field (Vixie, POSIX)"], ["seconds", "6-field, seconds first"], ["quartz", "Quartz"], ["aws", "AWS EventBridge"]] },
    { id: "zone", label: "Time zone", type: "text", default: "", placeholder: "Your zone, or e.g. Europe/London" },
  ],
  inputLabel: "Cron expression",
  sample: "*/15 9-17 * * 1-5",
  check: "Monday through Friday",
  related: ["time", "uuid", "regex"],
  prose: `Type a cron expression and the tool reads it back in words, lists what each field means, and shows the next 10 times it runs in your time zone or the one you name.

## Dialects

Cron is not one format. Classic cron (Vixie cron, cronie, most Linux systems and Kubernetes CronJobs) has 5 fields: minute, hour, day of month, month, day of week, with Sunday as 0 or 7. Some libraries add a seconds field in front, making 6. Quartz (Java schedulers) has seconds first, an optional year last, counts days of the week from 1 (Sunday) and adds \`?\` (no value), \`L\` (last), \`W\` (nearest weekday) and \`#\` (the nth weekday of the month). AWS EventBridge rules use 6 fields with the year last, the same extra characters, and always run in UTC.

**Detect** picks the dialect from the field count and the characters used, and says what it chose; set **Dialect** when the guess is wrong. Macros such as \`@daily\` are expanded.

## The day fields

In classic cron, if both day of month and day of week are restricted, the job runs on days that match either one: \`0 9 1 * 1\` runs on the 1st and on every Monday. If either field starts with \`*\`, both must match. Quartz and AWS avoid the question by requiring \`?\` in one of the two.

## Daylight saving

A job set for 02:30 does not have a 02:30 on the night clocks go forward, and a 01:30 job meets 01:30 twice when they go back. Such runs are marked. What happens then depends on the scheduler: cronie runs a skipped fixed-time job right after the jump, others skip it, and some run a repeated time twice. Check yours, or schedule in UTC.`,
});
