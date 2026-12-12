const minute = 60_000;
const day = 24 * 60 * minute;

const spokenNumbers: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

const numberToken = "(?:\\d+|" + Object.keys(spokenNumbers).join("|") + ")";
const timeEnd = "(?=$|[\\s.,!?;])";
const relative = new RegExp("^in\\s+(" + numberToken + ")\\s+(minutes?|hours?)" + timeEnd, "i");
const halfPast = new RegExp("^half\\s+past\\s+(" + numberToken + ")" + timeEnd, "i");
const clock = new RegExp("^(" + numberToken + ")(?::(\\d{2}))?(?:\\s*(a\\.?m\\.?|p\\.?m\\.?))?" + timeEnd, "i");
const observationClock = new RegExp("^(" + numberToken + ")(?::\\d{2}|\\s*(?:a\\.?m\\.?|p\\.?m\\.?))" + timeEnd, "i");

function numberFromToken(value: string): number {
  return /^\d+$/.test(value) ? Number(value) : spokenNumbers[value.toLowerCase()];
}

function asIso(time: number): string | null {
  const date = new Date(time);
  if (Number.isNaN(date.getTime()) || date.getUTCFullYear() < 0 || date.getUTCFullYear() > 9999) return null;
  return date.toISOString();
}

export function parseTime(fragment: string, shiftEnd: string, direction: "next" | "previous"): string | null {
  const text = fragment.trim().replace(/^(?:is\b\s*|:\s*)+/i, "").replace(/^(?:at|by|for)\s+/i, "");
  const reference = Date.parse(shiftEnd);
  const offset = shiftEnd.match(/([+-])(\d{2}):(\d{2})$/);
  const offsetMillis = offset
    ? (offset[1] === "-" ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])) * minute
    : 0;

  const duration = text.match(relative);
  if (duration) {
    if (direction === "previous" || !onlyPunctuation(text.slice(duration[0].length))) return null;
    const amount = numberFromToken(duration[1]);
    const unit = duration[2].toLowerCase().startsWith("hour") ? 60 : 1;
    return asIso(reference + amount * unit * minute);
  }

  const half = text.match(halfPast);
  const time = half ?? text.match(clock);
  if (!time) return null;
  if (direction === "next" && !onlyPunctuation(text.slice(time[0].length))) return null;
  let hour = numberFromToken(time[1]);
  const minutes = half ? 30 : Number(time[2] ?? 0);
  const period = half ? undefined : time[3]?.toLowerCase();

  if (hour > 23 || minutes > 59 || (half && (hour < 1 || hour > 12))) return null;
  if (period) {
    if (hour < 1 || hour > 12) return null;
    hour = hour % 12 + (period.startsWith("p") ? 12 : 0);
  }

  const ambiguousHour = !period && (half !== null || (!time[2] && hour >= 1 && hour <= 12));
  const wallTime = reference + offsetMillis;
  const interval = ambiguousHour ? day / 2 : day;
  const anchor = (ambiguousHour ? hour % 12 : hour) * 60 * minute + minutes * minute;
  const intervalsFromAnchor = (wallTime - anchor) / interval;
  const intervals = direction === "next" ? Math.ceil(intervalsFromAnchor) : Math.floor(intervalsFromAnchor);
  return asIso(anchor + intervals * interval - offsetMillis);
}

function onlyPunctuation(value: string): boolean {
  return /^[\s.,!?;]*$/.test(value);
}

export function findObservationTime(text: string, shiftEnd: string): string | null {
  const stated = /\bat\s+/i.exec(text);
  if (stated) return parseTime(text.slice(stated.index), shiftEnd, "previous");
  const prefix = text.trim().replace(/^(?:room\s+[a-z\d-]+\s*)/i, "");
  return observationClock.test(prefix) ? parseTime(prefix, shiftEnd, "previous") : null;
}
