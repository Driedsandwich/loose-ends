import { clinicalRouting, handoverInputSchema } from "./contracts.js";
import type { ActionCard, HandoverInput, HandoverResult, Slot } from "./contracts.js";
import { createParser, isRoomLabel, roomMentions } from "./parsing.js";
import type { ConfiguredEvent, TranscriptFragment } from "./parsing.js";

export { facilitySchema, handoverInputSchema, handoverOutputSchema } from "./contracts.js";
export type { ActionCard, FacilityConfig, HandoverInput, HandoverResult, Slot } from "./contracts.js";

type Item = {
  event: ConfiguredEvent | "clinical";
  observation: TranscriptFragment;
  fragments: TranscriptFragment[];
  roomRefs: string[];
};

const priorities = { urgent: 0, high: 1, normal: 2, low: 3 };

const prompts: Record<Slot, string> = {
  observed_time: "When was this observed?",
  next_check_time: "What time is the next check?",
  next_check_owner: "Who will do the next check?",
  fluid_intake_recorded: "Was fluid intake recorded?",
  reported_to: "Who was this reported to?",
};

function single<T>(values: T[]): T | undefined {
  const distinct = new Set(values);
  return distinct.size === 1 ? values[0] : undefined;
}

function followUp(card: ActionCard, roomRefs: string[]): string | undefined {
  if (card.unresolved_slots.length === 0) return undefined;
  if (card.event_type === "clinical") return "Which listed room does the clinical observation refer to?";
  const questions = card.unresolved_slots.map((slot) => {
    if (slot !== "room_id") return prompts[slot];
    return roomRefs.length ? "Which listed room does this refer to?" : "Which room does this refer to?";
  });
  return [card.observation + ".", ...questions].join(" ");
}

function compareCards(a: ActionCard, b: ActionCard): number {
  const urgency = priorities[a.urgency] - priorities[b.urgency];
  if (urgency) return urgency;
  const due = (a.due_time ?? "\uffff").localeCompare(b.due_time ?? "\uffff", "en");
  return due || a.source_span.start - b.source_span.start;
}

/** Check a handover without reading files, opening connections, or storing the result. */
export function checkHandover(input: HandoverInput): HandoverResult {
  const { facility, shift_end, transcript } = handoverInputSchema.parse(input);
  const parser = createParser(facility);
  const rooms = new Set(facility.rooms.map(({ room_id }) => room_id));
  const items: Item[] = [];
  let current: Item | undefined;
  let roomLabel: TranscriptFragment | undefined;

  for (const fragment of parser.fragments(transcript)) {
    const roomRefs = roomMentions(fragment.text);
    const event = parser.identify(fragment.text);
    if (event) {
      const inheritedRoom = roomRefs.length === 0 && roomLabel;
      current = {
        event,
        observation: fragment,
        fragments: inheritedRoom ? [inheritedRoom, fragment] : [fragment],
        roomRefs: inheritedRoom ? roomMentions(inheritedRoom.text) : roomRefs,
      };
      items.push(current);
    } else if (isRoomLabel(fragment.text) && roomRefs.length) {
      current = undefined;
      roomLabel = fragment;
      continue;
    } else if (current && current.event !== "clinical" && parser.isContinuation(fragment.text)
      && (roomRefs.length === 0 || single(roomRefs) === single(current.roomRefs))) {
      current.fragments.push(fragment);
    } else {
      current = undefined;
    }
    roomLabel = undefined;
  }

  const checked = items.map((item) => {
    const { event, observation, fragments, roomRefs } = item;
    const roomRef = single(roomRefs);
    const room_id = roomRef && rooms.has(roomRef) ? roomRef : null;
    const first = fragments[0];
    const last = fragments[fragments.length - 1];
    const source_span = { start: first.start, end: last.end, text: transcript.slice(first.start, last.end) };
    const roomGap: ActionCard["unresolved_slots"] = room_id ? [] : ["room_id"];
    let card: ActionCard;

    if (event === "clinical") {
      card = {
        room_id,
        event_type: "clinical",
        urgency: "urgent",
        observation: observation.text,
        due_time: null,
        owner: null,
        unresolved_slots: roomGap,
        slot_values: {},
        source_span,
        routing_note: clinicalRouting,
      };
    } else {
      const evidence = parser.readSlots(fragments, shift_end);
      const values = {
        observed_time: single(evidence.observed_time),
        next_check_time: single(evidence.next_check_time),
        next_check_owner: single(evidence.next_check_owner),
        fluid_intake_recorded: single(evidence.fluid_intake_recorded),
        reported_to: single(evidence.reported_to),
      };
      const { observed_time, fluid_intake_recorded, reported_to } = values;
      card = {
        room_id,
        event_type: event.event_type,
        urgency: event.urgency,
        observation: parser.getObservation(observation.text),
        due_time: values.next_check_time ?? null,
        owner: values.next_check_owner ?? null,
        unresolved_slots: [...roomGap, ...event.required_slots.filter((slot) => !values[slot])],
        slot_values: {
          ...(observed_time !== undefined && { observed_time }),
          ...(fluid_intake_recorded !== undefined && { fluid_intake_recorded }),
          ...(reported_to !== undefined && { reported_to }),
        },
        source_span,
        routing_note: null,
      };
    }
    return { card, question: followUp(card, roomRefs) };
  }).sort((a, b) => compareCards(a.card, b.card));

  return {
    cards: checked.map(({ card }) => card),
    questions: checked.flatMap(({ question }) => question ? [question] : []),
  };
}
