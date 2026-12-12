#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { NAME } from "./config.js";
import { checkHandover } from "./index.js";

const usage = NAME + "\nUsage: handover-check --config facility.json --shift-end ISO_TIMESTAMP --transcript transcript.txt";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      config: { type: "string" },
      "shift-end": { type: "string" },
      transcript: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  if (!values.config || !values["shift-end"] || !values.transcript) throw new Error(usage);
  const [config, transcript] = await Promise.all([readFile(values.config, "utf8"), readFile(values.transcript, "utf8")]);
  const result = checkHandover({ facility: JSON.parse(config), shift_end: values["shift-end"], transcript });
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : NAME + " check failed");
  process.exitCode = 1;
});
