import { z } from "zod";

export const clinicalRouting = "pass to the nurse or on-call clinician per local policy";

export const urgencySchema = z.enum(["urgent", "high", "normal", "low"]);
export const slotSchema = z.enum([
  "observed_time",
  "next_check_time",
  "next_check_owner",
  "fluid_intake_recorded",
  "reported_to",
]);

const label = z.string().trim().min(1).max(100);
const id = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
const roomId = z.string().regex(/^[1-9][0-9]{0,5}$/);
export const shiftEndSchema = z.iso.datetime({ offset: true }).refine((value) => Number.isFinite(Date.parse(value)));

function normalizePhrase(phrase: string): string {
  return phrase.trim().toLowerCase().replace(/[-‐‑–—\s]+/g, " ");
}

function unique(values: string[]): boolean {
  return new Set(values).size === values.length;
}

export const facilitySchema = z.strictObject({
  facility_id: id,
  rooms: z.array(z.strictObject({ room_id: roomId, resident_nickname: label })).min(1).max(1000),
  staff_roles: z.array(z.strictObject({
    role_id: id,
    aliases: z.array(label).min(1).max(20),
  })).min(1).max(100),
  event_types: z.array(z.strictObject({
    event_type: id.refine((value) => value !== "clinical"),
    phrases: z.array(label).min(1).max(30),
    urgency: urgencySchema,
    required_slots: z.array(slotSchema).refine(unique, "Required slots must be unique"),
  })).min(1).max(30),
}).superRefine((config, context) => {
  const groups = {
    rooms: config.rooms.map((room) => room.room_id),
    staff_roles: config.staff_roles.map((role) => role.role_id),
    event_types: config.event_types.map((event) => event.event_type),
  };
  for (const [key, values] of Object.entries(groups)) {
    if (!unique(values)) {
      context.addIssue({ code: "custom", path: [key], message: "IDs must be unique" });
    }
  }

  const aliasOwners = new Map<string, string>();
  config.staff_roles.forEach((role, index) => {
    for (const alias of [role.role_id, role.role_id.replace(/_/g, " "), ...role.aliases]) {
      const normalized = normalizePhrase(alias);
      const previous = aliasOwners.get(normalized);
      if (previous && previous !== role.role_id) {
        context.addIssue({ code: "custom", path: ["staff_roles", index], message: "Aliases must identify one role" });
      }
      aliasOwners.set(normalized, role.role_id);
    }
  });

  const phraseOwners = new Map<string, string>();
  config.event_types.forEach((event, index) => {
    for (const phrase of event.phrases) {
      const normalized = normalizePhrase(phrase);
      const previous = phraseOwners.get(normalized);
      if (previous && previous !== event.event_type) {
        context.addIssue({ code: "custom", path: ["event_types", index], message: "Phrases must identify one event type" });
      }
      phraseOwners.set(normalized, event.event_type);
    }
  });
});

export const handoverInputSchema = z.strictObject({
  facility: facilitySchema,
  shift_end: shiftEndSchema,
  transcript: z.string().max(50_000).refine((value) => value.trim().length > 0, "Transcript must contain text"),
});

export const handoverOutputSchema = z.strictObject({
  cards: z.array(z.strictObject({
    room_id: roomId.nullable(),
    event_type: id,
    urgency: urgencySchema,
    observation: z.string().min(1),
    due_time: z.iso.datetime().nullable(),
    owner: id.nullable(),
    unresolved_slots: z.array(z.union([slotSchema, z.literal("room_id")])),
    slot_values: z.strictObject({
      observed_time: z.iso.datetime().optional(),
      fluid_intake_recorded: z.boolean().optional(),
      reported_to: id.optional(),
    }),
    source_span: z.strictObject({
      start: z.int().nonnegative(),
      end: z.int().positive(),
      text: z.string().min(1),
    }),
    routing_note: z.literal(clinicalRouting).nullable(),
  })),
  questions: z.array(z.string().min(1)),
});

export type FacilityConfig = z.infer<typeof facilitySchema>;
export type HandoverInput = z.infer<typeof handoverInputSchema>;
export type HandoverResult = z.infer<typeof handoverOutputSchema>;
export type ActionCard = HandoverResult["cards"][number];
export type Slot = z.infer<typeof slotSchema>;
