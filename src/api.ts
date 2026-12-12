import { handoverInputSchema, shiftEndSchema } from "./contracts.js";
import type { HandoverResult } from "./contracts.js";
import { checkHandover } from "./index.js";

export type ShiftSelector = { facility_id: string; shift_end: string };

function key(selector: ShiftSelector): string {
  return selector.facility_id + "/" + new Date(shiftEndSchema.parse(selector.shift_end)).toISOString();
}

/** Create an independent, in-memory store for the HTTP-style operations. */
export function createHandoverApi() {
  const shifts = new Map<string, HandoverResult>();
  let latest: string | undefined;

  function postHandoverCheck(body: unknown): HandoverResult {
    const input = handoverInputSchema.parse(body);
    const result = checkHandover(input);
    latest = key({ facility_id: input.facility.facility_id, shift_end: input.shift_end });
    shifts.set(latest, {
      cards: result.cards.filter((card) => card.due_time || card.owner || card.routing_note || card.unresolved_slots.length),
      questions: result.questions,
    });
    return structuredClone(result);
  }

  function getShiftPendingActions(selector?: ShiftSelector): HandoverResult {
    const selected = selector ? key(selector) : latest;
    const pending = selected ? shifts.get(selected) : undefined;
    return pending ? structuredClone(pending) : { cards: [], questions: [] };
  }

  return { postHandoverCheck, getShiftPendingActions };
}
