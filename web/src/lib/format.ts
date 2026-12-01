const dateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
// Legal records need the time zone next to the time.
const dateTimeFmt = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZoneName: "short",
});
const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

export const fromUnix = (s: bigint | number) => new Date(Number(s) * 1000);

export function formatDate(d: Date): string {
  return dateFmt.format(d);
}

export function formatDateTime(d: Date): string {
  return dateTimeFmt.format(d);
}

export function formatRelative(d: Date, now = Date.now()): string {
  const sec = Math.round((d.getTime() - now) / 1000);
  const abs = Math.abs(sec);
  if (abs < 60) return rtf.format(sec, "second");
  if (abs < 3600) return rtf.format(Math.round(sec / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(sec / 3600), "hour");
  if (abs < 86_400 * 45) return rtf.format(Math.round(sec / 86_400), "day");
  return formatDate(d);
}

/** uqor → "12.5 QOR" */
export function formatQor(uqor: bigint): string {
  const whole = uqor / 1_000_000n;
  const frac = (uqor % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "").slice(0, 3);
  return `${whole.toLocaleString()}${frac ? `.${frac}` : ""} QOR`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
