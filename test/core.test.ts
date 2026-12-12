import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { z } from "zod";
import { checkHandover, handoverOutputSchema } from "../src/index.js";
import { example, expected, facility, root } from "./fixtures.js";

function check(transcript: string, shift_end = expected.shift_end) {
  return checkHandover({ facility, shift_end, transcript });
}

function card(transcript: string, shiftEnd?: string) {
  const result = check(transcript, shiftEnd);
  assert.equal(result.cards.length, 1);
  return result.cards[0];
}

const schema = JSON.parse(readFileSync(new URL("output.schema.json", root), "utf8"));
const ajv = new Ajv2020({ validateFormats: false });
const validates = ajv.compile(schema);

test("the shipped JSON Schema matches the library and rejects malformed cards", () => {
  assert.deepEqual(schema, z.toJSONSchema(handoverOutputSchema));
  assert.equal(validates({ cards: [{ room_id: 4 }], questions: [] }), false);
});

for (const [name, output] of Object.entries(expected.checks)) {
  test("example " + name + " matches expected cards and questions", () => {
    const input = example(name);
    const result = checkHandover(input);
    assert.deepEqual(result, output);
    assert.equal(validates(result), true, JSON.stringify(validates.errors));
    result.cards.forEach(({ source_span: span }) => {
      assert.equal(input.transcript.slice(span.start, span.end), span.text);
    });
  });
}

test("validates spoken and zero-padded room numbers against the facility list", () => {
  assert.equal(card("Room number six: refused dinner.").room_id, "6");
  assert.equal(card("Room #004 heater fault.").room_id, "4");
  assert.equal(card("Heater fault in room 4.").room_id, "4");
  assert.equal(card("Room 2:\nHeater fault.").room_id, "2");
  assert.equal(card("Room six hundred heater fault.").room_id, null);
});

test("unknown, missing, and ambiguous rooms stay unresolved", () => {
  for (const text of ["Room 99 heater fault.", "Heater fault.", "Room 2 and room 3 heater fault."]) {
    const item = card(text);
    assert.equal(item.room_id, null);
    assert.ok(item.unresolved_slots.includes("room_id"));
  }
  assert.match(check("Room 99 heater fault.").questions[0], /Which listed room/);
});

test("room context cannot leak into a separate observation or another room's next check", () => {
  const first = check("Room 2 refused dinner. Heater fault. Next check at 10.");
  assert.equal(first.cards[0].room_id, null);
  assert.equal(first.cards[1].room_id, "2");
  const second = card("Room 2 heater fault. Room 3 next check at 10 by night shift.");
  assert.equal(second.owner, null);
  assert.equal(second.due_time, null);
  const am = check("Room 2 heater fault. Re-check at 9 a.m. Room 3 heater fault.");
  assert.deepEqual(am.cards.map(({ room_id, due_time }) => [room_id, due_time]),
    [["2", "2026-12-13T00:00:00.000Z"], ["3", null]]);
});

test("new rooms in the same sentence start separate cards", () => {
  const result = check("Room 6 refused dinner and room 2 heater fault.");
  assert.deepEqual(result.cards.map(({ room_id }) => room_id), ["2", "6"]);
  assert.equal(result.cards[1].observation, "Room 6 refused dinner");
});

test("observation time and next check time use different cues", () => {
  const result = card("Room 6 refused dinner at 20:50. Next check at 22:30.");
  assert.equal(result.slot_values.observed_time, "2026-12-12T11:50:00.000Z");
  assert.equal(result.due_time, "2026-12-12T13:30:00.000Z");
  assert.equal(card("Room 6 refused dinner at 20:50.").due_time, null);
  assert.ok(card("Room 6 refused dinner. Next check at 22:30.").unresolved_slots.includes("observed_time"));
});

test("unqualified, explicit 24-hour, and AM/PM times resolve from the supplied offset", () => {
  assert.equal(card("Room 2 heater fault. Re-check at 10.").due_time, "2026-12-12T13:00:00.000Z");
  assert.equal(card("Room 2 heater fault. Re-check by 10.").due_time, "2026-12-12T13:00:00.000Z");
  assert.equal(card("Room 2 heater fault. Re-check at half past nine.").due_time, "2026-12-12T12:30:00.000Z");
  assert.equal(card("Room 2 heater fault. Re-check at 01:15.").due_time, "2026-12-12T16:15:00.000Z");
  assert.equal(card("Room 2 heater fault. Re-check at 9 a.m.").due_time, "2026-12-13T00:00:00.000Z");
  assert.equal(card("Room 2 heater fault. Re-check at 22:30.", "2026-12-12T21:00:00-04:00").due_time,
    "2026-12-13T02:30:00.000Z");
});

test("relative times use shift end and can cross midnight", () => {
  assert.equal(card("Room 2 heater fault. Re-check in two hours.", "2026-12-12T23:30:00Z").due_time,
    "2026-12-13T01:30:00.000Z");
  assert.equal(card("Room 2 heater fault. Re-check in 20 minutes.").due_time, "2026-12-12T12:20:00.000Z");
  assert.equal(card("Room 2 heater fault. Re-check at 21:00.").due_time, "2026-12-12T12:00:00.000Z");
});

test("invalid, tentative, or conflicting next-check times remain open", () => {
  for (const phrase of ["later.", "at 28:50.", "at 22:95.", "maybe at 10.", "at 10 and 11.", "at 22:30?",
    "at 22:30. Re-check at 23:30."]) {
    const result = card("Room 2 heater fault. Re-check " + phrase);
    assert.equal(result.due_time, null, phrase);
    assert.ok(result.unresolved_slots.includes("next_check_time"), phrase);
  }
});

test("owners resolve only from explicit check assignments and role aliases", () => {
  assert.equal(card("Room 2 heater fault. Owner: the duty lead.").owner, "shift_lead");
  assert.equal(card("Room 2 heater fault. Overnight staff will re-check at 10.").owner, "night_shift");
  assert.equal(card("Room 2 heater fault. Next check by maintenance at 10.").owner, "maintenance");
  assert.equal(card("Room 2 heater fault. Next check by maintenance at 10.").due_time, "2026-12-12T13:00:00.000Z");
  assert.equal(card("Room 2 heater fault. Reported to maintenance.").owner, null);
  for (const text of ["Owner: maintenance trainee.", "Owner: maintenance or shift lead.",
    "Owner: night shift. Owner: shift lead.", "Night shift or maintenance will re-check at 10."]) {
    assert.equal(card("Room 2 heater fault. " + text).owner, null, text);
  }
});

test("recording fluids requires a positive statement and preserves a stated no", () => {
  assert.equal(card("Room 6 refused dinner, fluid intake was recorded.").slot_values.fluid_intake_recorded, true);
  const notRecorded = card("Room 6 refused dinner. Fluid intake was not recorded.");
  assert.equal(notRecorded.slot_values.fluid_intake_recorded, false);
  assert.ok(notRecorded.unresolved_slots.includes("fluid_intake_recorded"));
  for (const text of ["Fluid intake will be recorded.", "Fluids recorded?", "Fluids recorded. Fluids not recorded."]) {
    assert.equal(card("Room 6 refused dinner. " + text).slot_values.fluid_intake_recorded, undefined, text);
  }
});

test("report recipients are separate from owners and must be confirmed", () => {
  const result = card("Room 9 heater fault, reported to the duty lead, re-check at 22:30 by maintenance.");
  assert.equal(result.slot_values.reported_to, "shift_lead");
  assert.equal(result.owner, "maintenance");
  assert.equal(result.due_time, "2026-12-12T13:30:00.000Z");
  assert.deepEqual(result.unresolved_slots, []);
  for (const text of ["Report to facilities.", "Will be reported to facilities.", "Not reported to facilities."]) {
    const pending = card("Room 9 heater fault. " + text + " Re-check at 22:30 by maintenance.");
    assert.equal(pending.slot_values.reported_to, undefined, text);
    assert.equal(pending.due_time, "2026-12-12T13:30:00.000Z", text);
  }
});

test("cards and questions sort by urgency, due time, and transcript position", () => {
  const result = check("Room 1 refused dinner. Room 2 heater fault. Re-check at 23:00. " +
    "Room 3 heater fault. Re-check at 22:15. Room 4 heater fault. Re-check at 22:15.");
  assert.deepEqual(result.cards.map(({ room_id }) => room_id), ["3", "4", "2", "1"]);
  assert.deepEqual(result.questions.map((question) => question.slice(0, 6)), ["Room 3", "Room 4", "Room 2", "Room 1"]);
});

test("source spans use exact half-open UTF-16 offsets", () => {
  const input = "🕙 Ready.\n  Room 2 heater fault. Reported to maintenance. \n";
  const result = card(input);
  assert.equal(result.source_span.start, input.indexOf("Room"));
  assert.equal(result.source_span.end, input.indexOf("maintenance.") + "maintenance.".length);
  assert.equal(input.slice(result.source_span.start, result.source_span.end), result.source_span.text);
});

test("unmatched operational text does not create guessed cards", () => {
  assert.deepEqual(check("Room 1 corridor lights were on."), { cards: [], questions: [] });
});

test("input validation rejects ambiguous facility configuration and shift ends without offsets", () => {
  assert.throws(() => check("Room 2 heater fault.", "2026-12-12T21:00:00"));
  const duplicate = { ...facility, rooms: [facility.rooms[0], facility.rooms[0]] };
  assert.throws(() => checkHandover({ ...example("01-missing-time"), facility: duplicate }), /IDs must be unique/);
});

const clinicalTranscripts = {
  medication: "Room 8 said, ‘Medication was taken.’",
  named_medication: "Room 8 mentioned paracetamol.",
  dosage: "Room 8 mentioned a dosage change.",
  diagnosis: "Room 8 reported a diagnosis.",
  symptoms_advice: "Room 8 repeated advice they were given about a headache.",
  mixed: "Room 8 refused dinner and mentioned medication, re-check by night shift at 22:30.",
};

for (const [name, text] of Object.entries(clinicalTranscripts)) {
  test("clinical guardrail preserves only the spoken " + name + " observation and the routing note", () => {
    const result = check(text);
    assert.deepEqual(result, {
      cards: [{
        room_id: "8",
        event_type: "clinical",
        urgency: "urgent",
        observation: text,
        due_time: null,
        owner: null,
        unresolved_slots: [],
        slot_values: {},
        source_span: { start: 0, end: text.length, text },
        routing_note: "pass to the nurse or on-call clinician per local policy",
      }],
      questions: [],
    });
  });
}

test("a clinical mention with no room gets only a room clarification", () => {
  const result = check("Medication was mentioned. Re-check at 10 by night shift.");
  assert.deepEqual(result.cards[0].unresolved_slots, ["room_id"]);
  assert.equal(result.cards[0].owner, null);
  assert.deepEqual(result.questions, ["Which listed room does the clinical observation refer to?"]);
});
