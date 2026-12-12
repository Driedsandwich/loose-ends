import { readFileSync } from "node:fs";
import { facilitySchema } from "../src/index.js";
import type { HandoverResult } from "../src/index.js";

export const root = new URL("../../", import.meta.url);
export const facility = facilitySchema.parse(JSON.parse(readFileSync(new URL("examples/facility.json", root), "utf8")));
export const expected: { shift_end: string; checks: Record<string, HandoverResult> } =
  JSON.parse(readFileSync(new URL("examples/expected.json", root), "utf8"));

export function example(name: string) {
  return {
    facility,
    shift_end: expected.shift_end,
    transcript: readFileSync(new URL("examples/" + name + ".txt", root), "utf8"),
  };
}
