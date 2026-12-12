# Loose Ends

[Public GitHub repository](https://github.com/Driedsandwich/loose-ends) · [GitHub Pages demo](https://driedsandwich.github.io/loose-ends/)

Loose Ends helps staff at care homes and shelters check an English shift handover before the next team takes over. Paste or type the handover text, or use **Record** to turn speech into text on the device where supported. The app shows each recognized event as an action card, a summary linked to the original wording. A gap is a missing detail such as a room, who will do a check, or when the check is due.

![Loose Ends review of an example handover, with the transcript beside the action cards](screenshots/01-review.png)

## Quick start

Use Node.js 22.12 or later and npm. Run each command from the repository root.

Install dependencies.

```sh
npm ci
```

Build the browser app and the Node.js tools.

```sh
npm run build
```

Run the web app locally.

```sh
npm run dev
```

Open the local address printed by Vite. The app starts with an example. On the **Room 6** card, select **Set time** to enter when staff will next check on the resident who refused dinner.

- To check your own text, open **Paste handover**, paste or type into **Transcript**, set **Shift end (local)**, and select **Check handover**.
- To try another bundled example, open **Paste handover**, choose an entry under **Load an example**, and select **Check handover**. The example fills in the text and shift end for you.
- To speak the handover, select **Record**. On a supported browser, select **Stop recording** when done, review and correct the text, check the shift end, and select **Check handover**. You can paste or type in the same dialog if on-device English speech recognition is unavailable.

Answer each gap or select **Pass on** and confirm **Pass on unresolved** to leave that question visible for the incoming staff. **Confirm handover** opens **Night shift**, the app's name for the next-shift view. It shows pending actions in due-time order, with untimed actions at the end and passed-on questions still visible. Show the view to the incoming team on the same device during the handover.

### Static build and tests

The self-contained browser build is in `dist/site/` and uses relative asset paths. Run `npm run preview` to open that build locally. The GitHub Pages workflow deploys `dist/site/` on pushes to `main` when Pages is set to use GitHub Actions. The CLI and MCP server also use generated files from `npm run build`, so the repository only needs their source.

Run `npm test` for the Node.js tests and `npm run typecheck` for the TypeScript checks. For the browser suite, `npx playwright install chromium` installs the Chromium version required by this project's Playwright version. Run it once per required version if that browser is missing.

```sh
npx playwright install chromium
npm run build
npm run test:e2e
```

The recorded verification includes the commands, pass counts, and a browser run against the build served under `/loose-ends/`. [Verification results](CHECKS.md)

## Command-line example

The `handover-check` command-line interface (CLI) runs the same checker as the browser. After `npm run build`, this repository's `check` npm script runs the compiled CLI against the bundled facility and transcript.

```sh
npm run --silent check -- \
  --config examples/facility.json \
  --shift-end 2026-12-12T21:00:00+09:00 \
  --transcript examples/01-missing-time.txt
```

The output preserves `20:45` in the source text. The structured `observed_time` is the same instant expressed in Coordinated Universal Time (UTC). The input shift has an offset of `+09:00`, so `20:45` local is `11:45Z`, where `Z` means UTC.

```json
{
  "cards": [
    {
      "room_id": "6",
      "event_type": "refused_meal",
      "urgency": "normal",
      "observation": "Room 6 refused dinner at 20:45",
      "due_time": null,
      "owner": "night_shift",
      "unresolved_slots": ["next_check_time"],
      "slot_values": {
        "observed_time": "2026-12-12T11:45:00.000Z",
        "fluid_intake_recorded": true
      },
      "source_span": {
        "start": 0,
        "end": 81,
        "text": "Room 6 refused dinner at 20:45. Fluid intake recorded. Night shift will re-check."
      },
      "routing_note": null
    }
  ],
  "questions": ["Room 6 refused dinner at 20:45. What time is the next check?"]
}
```

## Use from an AI assistant

MCP (Model Context Protocol) is a standard way for AI assistants to call local tools.

After `npm run build`, start the MCP server from the repository root.

```sh
npm run --silent mcp
```

In an MCP-compatible client, set the working directory to the repository root, the command to `npm`, and the arguments to `["run", "--silent", "mcp"]`. The client communicates over standard input and output (stdio). Pass these three fields to `handover_check`.

- `facility`, the JSON object from the example facility file. It contains a `facility_id`, `rooms` with string room IDs and resident nicknames, `staff_roles` with role IDs and alternate phrases, and `event_types`. Each event type lists the phrases to match, its urgency, and the details the checker should look for in `required_slots`. [Example facility JSON](examples/facility.json)
- `shift_end`, an ISO 8601 date and time with a timezone offset, such as `2026-12-12T21:00:00+09:00`. A follow-up time such as “at ten” is the first matching local clock time at or after shift end. A 21:00 shift end makes it 22:00 that evening. If the next match falls after midnight, the checker uses the following date.
- `transcript`, the English handover text as a string. [Example transcript](examples/01-missing-time.txt)

The tool returns action cards and questions as structured JSON. [MCP server](src/mcp.ts) · [Output JSON Schema](output.schema.json)

## Local HTTP API

After `npm run build`, start the local HTTP server from the repository root.

```sh
npm run http
```

It listens on `127.0.0.1:3000` by default. Send `POST /api/handover-check` with the same three JSON fields as the MCP tool. The HTTP endpoint returns the same cards and questions. The server also keeps pending cards and questions in memory by facility and shift end for `GET /api/shift-pending-actions`. Restarting the server clears those results. The browser demo runs the checker directly on the device. [HTTP routes](src/http.ts) · [TypeScript library](src/index.ts)

## Limits

- The checker uses rules for configured English phrases and can miss unfamiliar wording. The browser uses the bundled rooms and staff roles. The CLI and MCP tool accept a facility configuration.
- Review the source text and confirm answers yourself. When the checker recognizes clinical wording about medication, dosage, diagnoses, or symptoms such as dizziness, it preserves the original wording and adds a fixed instruction to pass it to the nurse or on-call clinician under the facility's own procedures. Clinical decisions stay with staff.
- Reloading the page resets the browser transcript and answers. The browser has no shared queue, export, or completion tracking. Recording requires on-device English speech recognition and the app has no cloud fallback.

## AI disclosure

Gemini 4 Carbon, Gemini 4 Hydrogen and Grok 4.7 generated the candidate ideas, and Claude Opus 5.5, GPT-6.2 Sol, Grok 4.7 and Gemini 4 Hydrogen scored them; Gemini 4 Carbon proposed this idea. This selection was the screening of candidate ideas for the hackathon. Loose Ends is the project described here. Codex (GPT-6.2 Sol) wrote the code, tests and screenshots. Claude (Opus 5.5) wrote the build instructions and reviewed the results. The participant (the person submitting this project) decided to enter, chose to submit the ideas that passed this selection, and is responsible for the final submission.

## License

[MIT](LICENSE)
