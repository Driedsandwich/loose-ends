import facilityData from "../../examples/facility.json";
import missingTime from "../../examples/01-missing-time.txt?raw";
import missingOwner from "../../examples/02-missing-owner.txt?raw";
import missingRoom from "../../examples/03-missing-room.txt?raw";
import vagueLater from "../../examples/04-vague-later.txt?raw";
import medication from "../../examples/05-medication.txt?raw";
import { checkHandover, facilitySchema } from "../index.js";
import type { ActionCard } from "../index.js";
import { parseTime } from "../time.js";

export const facility = facilitySchema.parse({
  ...facilityData,
  event_types: [...facilityData.event_types, {
    event_type: "spare_blanket",
    phrases: ["spare blanket"],
    urgency: "low",
    required_slots: ["next_check_time", "next_check_owner"],
  }],
});

export const examples = [
  { label: "Missing time", text: missingTime },
  { label: "Missing owner", text: missingOwner },
  { label: "Missing room", text: missingRoom },
  { label: "Vague “later”", text: vagueLater },
  { label: "Medication", text: medication },
];

export const demo = {
  shiftEnd: "2026-12-12T22:00:00+09:00",
  transcript: [
    "21:44 Room 3 asked for a spare blanket. Due at 22:15 by night shift.",
    "21:47 Room 6 refused dinner. Night shift will re-check.",
    "21:52 Room 9 reported a heater fault. Reported to maintenance. Re-check at 22:45.",
  ].join("\n"),
};

export type Gap = ActionCard["unresolved_slots"][number];
export type Answer = string | boolean | null;
export type Card = {
  id: number;
  source: ActionCard;
  answers: Partial<Record<Gap, Answer>>;
};

export const gapQuestions: Record<Gap, string> = {
  room_id: "Which room does this refer to?",
  observed_time: "When was this observed?",
  fluid_intake_recorded: "Was fluid intake recorded?",
  next_check_time: "What time will the night shift re-check?",
  next_check_owner: "Who will do the next check?",
  reported_to: "Who was this reported to?",
};

export function check(transcript: string, shiftEnd: string) {
  return checkHandover({ facility, shift_end: shiftEnd, transcript }).cards
    .sort((a, b) => a.source_span.start - b.source_span.start)
    .map((source, id): Card => ({ id, source, answers: {} }));
}

export function roomLabel(card: Card): string {
  const room = card.answers.room_id ?? card.source.room_id;
  return room ? "Room " + room : "Room unassigned";
}

export function roleLabel(role: string): string {
  if (role === "night_shift") return "Night staff";
  const label = role.replaceAll("_", " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function title(card: Card): string {
  switch (card.source.event_type) {
    case "spare_blanket": return "Deliver spare blanket";
    case "heater_fault": return "Heater fault";
    case "refused_meal": {
      const meal = card.source.observation.match(/\brefused (?:a )?(dinner|supper|breakfast|lunch|meal)\b/i)?.[1].toLowerCase() ?? "meal";
      return meal.charAt(0).toUpperCase() + meal.slice(1) + " refused";
    }
    case "clinical": return "Clinical observation";
    default: return card.source.observation;
  }
}

export function routingNote(card: Card): string {
  const note = card.source.routing_note;
  return note ? note.charAt(0).toUpperCase() + note.slice(1) : "";
}

export function dueTime(card: Card): string | null {
  return card.source.due_time ?? (card.answers.next_check_time as string | undefined) ?? null;
}

export function owner(card: Card): string | null {
  return card.source.owner ?? (card.answers.next_check_owner as string | undefined) ?? null;
}

export function openGaps(card: Card): Gap[] {
  return card.source.unresolved_slots.filter((gap) => card.answers[gap] === undefined);
}

export function passedGaps(card: Card): Gap[] {
  return card.source.unresolved_slots.filter((gap) => card.answers[gap] === null);
}

export function sourceTime(card: Card, shiftEnd: string): string {
  return timestampPrefix(card.source.source_span.text)?.[1]
    ?? formatClock(card.source.slot_values.observed_time, shiftEnd);
}

export function timestampPrefix(text: string) {
  return /^\[?((?:[01]\d|2[0-3]):[0-5]\d)\]?(?:[ \t]*[-–—][ \t]*|[ \t]+)/.exec(text);
}

function shiftWallTime(time: string, shiftEnd: string): string {
  const offset = /([+-])(\d\d):(\d\d)$/.exec(shiftEnd);
  const minutes = offset ? (offset[1] === "-" ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])) : 0;
  return new Date(Date.parse(time) + minutes * 60_000).toISOString();
}

export function formatClock(time: string | undefined, shiftEnd: string): string {
  return time ? shiftWallTime(time, shiftEnd).slice(11, 16) : "";
}

export function formatDue(time: string, shiftEnd: string): string {
  const wallTime = shiftWallTime(time, shiftEnd);
  const date = wallTime.slice(0, 10);
  const clock = wallTime.slice(11, 16);
  return date === shiftEnd.slice(0, 10) ? clock : clock + " · " + date;
}

export function localShiftEnd(value: string): string | null {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  // Reject a local time that the browser moves forward across a clock change.
  if (datetimeValue(date) !== value) return null;
  const offset = -date.getTimezoneOffset();
  const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, "0");
  const minutes = String(Math.abs(offset) % 60).padStart(2, "0");
  return value + ":00" + (offset < 0 ? "-" : "+") + hours + ":" + minutes;
}

export function datetimeValue(date = new Date()): string {
  const wallTime = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return wallTime.toISOString().slice(0, 16);
}

export function answerTime(value: string, shiftEnd: string, gap: Gap): string | null {
  return parseTime(value, shiftEnd, gap === "observed_time" ? "previous" : "next");
}
