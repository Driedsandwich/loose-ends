import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createHandoverApi } from "../src/api.js";
import { createHandoverHttpServer } from "../src/http.js";
import { example, expected, root } from "./fixtures.js";

const exec = promisify(execFile);
const first = "01-missing-time";
const other = "05-medication";
const empty = { cards: [], questions: [] };

test("CLI reads all three inputs and prints only the structured result to stdout", async () => {
  const help = await exec(process.execPath, ["dist/src/cli.js", "--help"], { cwd: fileURLToPath(root) });
  assert.match(help.stdout, /^Loose Ends\nUsage: handover-check /);
  const { stdout, stderr } = await exec(process.execPath, [
    "dist/src/cli.js",
    "--config", "examples/facility.json",
    "--shift-end", expected.shift_end,
    "--transcript", "examples/" + first + ".txt",
  ], { cwd: fileURLToPath(root) });
  assert.equal(stderr, "");
  assert.deepEqual(JSON.parse(stdout), expected.checks[first]);
});

test("plain API functions isolate instances and snapshots", () => {
  const api = createHandoverApi();
  const separate = createHandoverApi();
  assert.deepEqual(api.getShiftPendingActions(), empty);
  const posted = api.postHandoverCheck(example(first));
  posted.cards.length = 0;
  const queried = api.getShiftPendingActions();
  assert.deepEqual(queried, expected.checks[first]);
  queried.questions.length = 0;
  assert.deepEqual(api.getShiftPendingActions(), expected.checks[first]);
  assert.deepEqual(separate.getShiftPendingActions(), empty);
});

test("HTTP routes store the latest successful check and support selecting a facility and shift", async (t) => {
  const server = createHandoverHttpServer();
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const origin = "http://127.0.0.1:" + addr.port;
  const checkUrl = origin + "/api/handover-check";
  const pendingUrl = origin + "/api/shift-pending-actions";
  const input = example(first);

  const post = (body: unknown) => fetch(checkUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  assert.deepEqual(await (await fetch(pendingUrl)).json(), empty);
  const response = await post(input);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /application\/json/);
  assert.deepEqual(await response.json(), expected.checks[first]);
  assert.deepEqual(await (await fetch(pendingUrl)).json(), expected.checks[first]);

  const nextInput = example(other);
  nextInput.facility = { ...nextInput.facility, facility_id: "another-facility" };
  assert.equal((await post(nextInput)).status, 200);
  assert.deepEqual(await (await fetch(pendingUrl)).json(), expected.checks[other]);

  const query = new URLSearchParams({
    facility_id: input.facility.facility_id,
    shift_end: new Date(input.shift_end).toISOString(),
  });
  assert.deepEqual(await (await fetch(pendingUrl + "?" + query)).json(), expected.checks[first]);
  query.set("shift_end", "2026-12-13T12:00:00Z");
  assert.deepEqual(await (await fetch(pendingUrl + "?" + query)).json(), empty);

  assert.equal((await post({ ...input, transcript: "" })).status, 400);
  assert.equal((await fetch(checkUrl, { method: "POST", body: "{" })).status, 400);
  assert.equal((await fetch(checkUrl, { method: "POST", body: "a".repeat(1_048_577) })).status, 413);
  assert.equal((await fetch(pendingUrl + "?facility_id=demo-shelter")).status, 400);
  assert.equal((await fetch(origin + "/unknown")).status, 404);
  const methodError = await fetch(checkUrl);
  assert.equal(methodError.status, 405);
  assert.equal(methodError.headers.get("allow"), "POST");
  assert.deepEqual(await (await fetch(pendingUrl)).json(), expected.checks[other]);

  // A corrected submission for the same shift replaces the previous result.
  const replacement = await post({ ...input, transcript: "The corridor lights were on." });
  assert.equal(replacement.status, 200);
  assert.deepEqual(await (await fetch(pendingUrl)).json(), empty);
});

test("stdio MCP advertises handover_check and returns schema-valid structured output", { timeout: 15_000 }, async (t) => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("dist/src/mcp.js", root))],
    stderr: "pipe",
  });
  let diagnostics = "";
  transport.stderr?.on("data", (chunk: Buffer) => {
    diagnostics += chunk.toString();
  });
  const client = new Client({ name: "handover-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(transport);
  assert.equal(client.getServerVersion()?.name, "loose-ends");
  assert.equal(client.getServerVersion()?.title, "Loose Ends");
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name), ["handover_check"]);
  assert.equal(tools[0].title, "Loose Ends handover check");
  assert.match(tools[0].description ?? "", /Loose Ends/);
  assert.ok(tools[0].outputSchema);
  const response = await client.callTool({ name: "handover_check", arguments: example(other) });
  assert.equal(response.isError, undefined);
  assert.deepEqual(response.structuredContent, expected.checks[other]);
  assert.deepEqual(response.content, [{ type: "text", text: JSON.stringify(expected.checks[other]) }]);
  const bad = await client.callTool({
    name: "handover_check",
    arguments: { ...example(other), shift_end: "21:00" },
  });
  assert.equal(bad.isError, true);
  assert.equal(diagnostics, "");
});
