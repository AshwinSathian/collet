import type { Detector } from "./types";

export const detectors: Detector[] = [
  {
    id: "password-hash",
    tool: "password-hash",
    mode: "decode",
    test(s) {
      let m = /^\$2([aby])\$(\d\d)\$[./A-Za-z0-9]{53}$/.exec(s);
      if (m) return { summary: `bcrypt hash ($2${m[1]}$), cost ${Number(m[2])}`, certain: true };
      m = /^\$(argon2(?:id|i|d))\$(?:v=\d+\$)?m=(\d+),t=(\d+),p=(\d+)\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/.exec(s);
      if (m) return { summary: `${m[1]} hash, ${Math.round(Number(m[2]) / 1024)} MiB, ${m[3]} passes`, certain: true };
      return null;
    },
  },
];
