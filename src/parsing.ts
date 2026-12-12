import type { FacilityConfig } from "./contracts.js";
import { findObservationTime, parseTime } from "./time.js";

type Role = FacilityConfig["staff_roles"][number];
type Event = FacilityConfig["event_types"][number];
type Fragment = { start: number; end: number; text: string };

type Field = "next" | "owner" | "report" | "fluid" | "observed";
type Clause = { field: Field; text: string; lead?: string };

type Evidence = {
  observed_time: string[];
  next_check_time: string[];
  next_check_owner: string[];
  fluid_intake_recorded: boolean[];
  reported_to: string[];
};

const roleUncertain = /\b(?:never|maybe|possibly|probably|either|or|unknown|unassigned|tbd|not)\b/i;
const timeUncertain = /\b(?:never|maybe|possibly|probably|either|or|unknown|later|tbd|not|around|ish|approximately|about|tomorrow|yesterday)\b/i;
const clinicalCue = /\b(?:med(?:ication)?s?|medic(?:ine|ines|ated)|pills?|tablets?|prescrib\w*|prescriptions?|dos(?:e|es|ed|ing|age|ages)|milligrams?|micrograms?|diagnos\w*|symptom\w*|clinical|treatment|injections?|inhalers?|insulin|antibiotics?|painkillers?|paracetamol|acetaminophen|ibuprofen|aspirin|pain|fever|nausea|vomit\w*|dizzy|dizziness|shortness of breath|(?:difficulty|trouble) breathing|breathing difficult\w*|chest tightness|headache|rash|swelling|cough\w*|bleed\w*|ble[dn]|injur\w*|seizure\w*|infection\w*|pneumonia|diabetes|asthma|unwell)\b|\b\d+(?:\.\d+)?\s*(?:mg|mcg|μg)\b/i;

const roomNumberWords: Record<string, string> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6",
  seven: "7", eight: "8", nine: "9", ten: "10", eleven: "11", twelve: "12",
  thirteen: "13", fourteen: "14", fifteen: "15", sixteen: "16", seventeen: "17",
  eighteen: "18", nineteen: "19", twenty: "20",
};
const roomWords = Object.keys(roomNumberWords).join("|");
const roomToken = "(?:\\d+|(?:" + roomWords + ")(?!\\s+(?:" + roomWords + "|hundred|thousand)\\b))";
const roomPrefix = "\\broom\\s*(?:number\\s+|#\\s*)?";
const roomPattern = new RegExp(roomPrefix + "(" + roomToken + ")(?![\\w-])", "gi");
const multipleRooms = new RegExp(
  "\\brooms\\s+" + roomToken + "\\b|" + roomPrefix + roomToken + "\\s+(?:and|or|to)\\s+" + roomToken + "\\b",
  "i",
);

function literalPattern(phrase: string): string {
  return phrase.trim().split(/[-‐‑–—\s]+/g)
    .map((part) => part.replace(/[.*+?^{}$()|[\]\\]/g, "\\$&"))
    .join("[-‐‑–—\\s]+");
}

function trimFragment(source: string, start: number, end: number): Fragment {
  const slice = source.slice(start, end);
  const leadingSpace = slice.length - slice.trimStart().length;
  return { start: start + leadingSpace, end: start + slice.trimEnd().length, text: slice.trim() };
}

function cleanPhrase(text: string): string {
  return text.replace(/[\s:,.!;?–—-]+$/, "").trim();
}

export function roomMentions(text: string): string[] {
  if (multipleRooms.test(text)) return ["multiple"];
  return [...new Set([...text.matchAll(roomPattern)].map((match) => {
    const value = match[1].toLowerCase();
    return roomNumberWords[value] ?? value.replace(/^0+(?=\d)/, "");
  }))];
}

export function isRoomLabel(text: string): boolean {
  return cleanPhrase(text).replace(roomPattern, "").trim() === "";
}

export function createParser(facility: FacilityConfig) {
  const eventMatchers = facility.event_types.flatMap((event) => event.phrases.map((phrase) => ({
    event, matcher: new RegExp("(?<!\\w)" + literalPattern(phrase) + "(?!\\w)", "i"),
  })));
  const roles = facility.staff_roles.flatMap((role) => (
    [...new Set([role.role_id, role.role_id.replace(/_/g, " "), ...role.aliases])]
      .map((alias) => ({ role, pattern: literalPattern(alias) }))
  )).sort((a, b) => b.pattern.length - a.pattern.length);
  const roleAlternative = roles.map(({ pattern }) => pattern).join("|");
  const ownerLead = "(?:(?<lead>(?:" + roleAlternative + "))\\s+(?:will\\s+|to\\s+))?";
  const check = "(?:next[- ]check|re[- ]?check|check again|follow[- ]up check)";
  const markers = new RegExp("\\b(?:" + [
    "(?<owner>" + check + "[ -]owner|check owner|owner)",
    "(?<next>" + ownerLead + check + "(?:[ -]time)?|due(?:\\s+time)?)",
    "(?<report>report(?:ed)?\\s+to|report\\s+recipient)",
    "(?<fluid>fluid(?:s|\\s+intake)?)",
    "(?<observed>observed(?:\\s+time)?|observation\\s+time|noted\\s+at)",
  ].join("|") + ")\\b", "gi");
  const exactRoles = roles.map(({ role, pattern }) => ({ role, matcher: new RegExp("^" + pattern + "$", "i") }));

  function statedRole(text: string): string | undefined {
    if (roleUncertain.test(text) || /^\W*(?:no|none)\b/i.test(text)) return undefined;
    const value = cleanPhrase(text).replace(/^(?:(?:is|the|by|to)\b[\s:]*|:\s*)+/i, "");
    return exactRoles.find(({ matcher }) => matcher.test(value))?.role.role_id;
  }

  function clauses(text: string): { head: string; fields: Clause[] } {
    const matches = [...text.matchAll(markers)];
    const fields = matches.map((match, index) => {
      const field = (["owner", "next", "report", "fluid", "observed"] as const).find((key) => match.groups?.[key])!;
      const after = text.slice(match.index + match[0].length, matches[index + 1]?.index)
        .replace(/\s+\b(?:and|then|but)\b\s*$/i, "");
      const before = text.slice(0, match.index);
      const negated = /\b(?:not(?:\s+yet)?|never|no|may|might|maybe|possibly|won't|will be|to be)\s*$/i.test(before);
      const plannedReport = /^report\s+to$/i.test(match.groups?.report ?? "");
      const lead = /\bor\s*$/i.test(before) ? undefined : match.groups?.lead;
      return { field, text: (negated || plannedReport ? "not " : "") + after, lead };
    });
    return { head: text.slice(0, matches[0]?.index), fields };
  }

  function identify(text: string): Event | "clinical" | undefined {
    if (clinicalCue.test(text)) return "clinical";

    const candidates = eventMatchers.flatMap(({ event, matcher }) => {
      const match = matcher.exec(text);
      if (!match) return [];
      const before = text.slice(0, match.index);
      if (/\b(?:no|not|never|without|might have|may have)\s*$/i.test(before)) return [];
      return [{ event, start: match.index, length: match[0].length }];
    });
    return candidates.sort((a, b) => a.start - b.start || b.length - a.length)[0]?.event;
  }

  function fragments(transcript: string): Fragment[] {
    const parts: Fragment[] = [];
    const boundaries = /[;!?\n]+|(?<!\b[ap]\.m)\.(?=\s|$)|\.(?=\s+room\b)/gi;
    let start = 0;
    for (const match of transcript.matchAll(boundaries)) {
      const end = match.index + match[0].length;
      parts.push(trimFragment(transcript, start, end));
      start = end;
    }
    parts.push(trimFragment(transcript, start, transcript.length));

    return parts.filter((part) => /[\p{L}\p{N}]/u.test(part.text)).flatMap((part) => {
      const split: Fragment[] = [];
      let from = part.start;
      for (const match of part.text.matchAll(roomPattern)) {
        const to = part.start + match.index;
        if (to === from || !identify(transcript.slice(from, to))) continue;
        // "Heater fault in room 4" belongs to the current item.
        const before = transcript.slice(from, to);
        const after = transcript.slice(to, part.end);
        const newRoom = roomMentions(before).length || /\b(?:and|then|also)\s*$/i.test(before);
        if (newRoom && identify(after)) {
          split.push(trimFragment(transcript, from, to));
          from = to;
        }
      }
      split.push(trimFragment(transcript, from, part.end));
      return split;
    });
  }

  function isContinuation(text: string): boolean {
    const { head, fields } = clauses(text.replace(roomPattern, " "));
    const prefix = cleanPhrase(head).replace(/^(?:and|also|then)\b\s*/i, "");
    return fields.length > 0 && /^(?:not(?:\s+yet)?|never|no|will be|to be)?$/i.test(prefix);
  }

  function getObservation(text: string): string {
    return cleanPhrase(clauses(text).head.replace(/\s+\b(?:and|then|but|also)\b\s*$/i, "")) || cleanPhrase(text);
  }

  function readSlots(fragments: Fragment[], shiftEnd: string): Evidence {
    const evidence: Evidence = {
      observed_time: [], next_check_time: [], next_check_owner: [], fluid_intake_recorded: [], reported_to: [],
    };
    for (const { text } of fragments) {
      if (text.endsWith("?")) continue;
      const { head, fields } = clauses(text);
      const time = !timeUncertain.test(head) && findObservationTime(head, shiftEnd);
      if (time) evidence.observed_time.push(time);
      for (const { field, text: value, lead } of fields) {
        if (field === "next") {
          const checkDetails = value.trim();
          const by = checkDetails.match(/\bby\s+(.+)$/i);
          const ownerAndTime = by?.[1].match(/^(.+?)\s+((?:at|in|for)\s+.+)$/i);
          const byOwner = by && statedRole(ownerAndTime?.[1] ?? by[1]);
          const timeText = by?.index === 0 && byOwner
            ? ownerAndTime?.[2] ?? ""
            : by?.index ? checkDetails.slice(0, by.index) : checkDetails;
          const nextTime = !timeUncertain.test(timeText) && parseTime(timeText, shiftEnd, "next");
          if (nextTime) evidence.next_check_time.push(nextTime);
          if (lead && !roleUncertain.test(value)) {
            const stated = statedRole(lead);
            if (stated) evidence.next_check_owner.push(stated);
          }
          if (byOwner && !/^\s*not\b/i.test(value)) evidence.next_check_owner.push(byOwner);
        } else if (field === "owner" || field === "report") {
          const role = statedRole(value);
          if (role) evidence[field === "owner" ? "next_check_owner" : "reported_to"].push(role);
        } else if (field === "observed") {
          const observed = !timeUncertain.test(value) && parseTime(value, shiftEnd, "previous");
          if (observed) evidence.observed_time.push(observed);
        } else if (field === "fluid") {
          const recorded = cleanPhrase(value);
          if (/^(?:was\s+|is\s+)?(?:not(?:\s+yet)?\s+recorded|unrecorded|recorded\s*(?::|=|\bis\b)?\s*no)$/i.test(recorded)) {
            evidence.fluid_intake_recorded.push(false);
          } else if (/^(?:was\s+|is\s+)?recorded(?:\s*(?::|=|\bis\b)?\s*yes)?$/i.test(recorded)) {
            evidence.fluid_intake_recorded.push(true);
          }
        }
      }
    }
    return evidence;
  }

  return { identify, fragments, isContinuation, getObservation, readSlots };
}

export type TranscriptFragment = Fragment;
export type ConfiguredEvent = Event;
