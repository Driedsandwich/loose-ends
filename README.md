# Loose Ends

[GitHub repository](https://github.com/Driedsandwich/loose-ends) · [GitHub Pages demo](https://driedsandwich.github.io/loose-ends/) · [Demo video](https://youtu.be/nvJ9QYonfz8)

Try Loose Ends in the browser to review an English shift handover, or follow the setup below to run it locally. Each action card summarizes a recognized event and links to the original wording. The app asks a question on the card for each gap, such as a missing room, staff role, or due time.

![Loose Ends review of an example handover, with the transcript beside the action cards](screenshots/01-review.png)

## Quick start

Use Node.js 22.12 or later and npm. Run each command from the repository root.

Install the project's dependencies before running the app or its tools and tests.

```sh
npm ci
```

Start the web app in development mode.

```sh
npm run dev
```

Open the local address printed by Vite. The app starts with an example. On the **Room 6** card, select **Set time** to enter when staff will next check on the resident who refused dinner.

- To check your own text, open **Paste handover**, paste or type into **Transcript**, set **Shift end (local)**, and select **Check handover**.
- To try another bundled example, open **Paste handover**, choose an entry under **Load an example**, and select **Check handover**. The example fills in the text and shift end for you.
- To speak the handover, select **Record**. On a supported browser, select **Stop recording** when done, review and correct the text, check the shift end, and select **Check handover**. You can paste or type in the same dialog if on-device English speech recognition is unavailable.

Each question on a card has controls for answering it or passing it on.

- Select the answer control next to the question, such as **Set time** or **Assign owner**. Enter a time or choose a room or staff role in the dialog, then select **Save answer**. For the fluid intake question, select **Yes** or **No** directly on the card.
- To leave a question open for the next team, select **Pass on** next to it, then select **Pass on unresolved** in the confirmation dialog.

Once every gap has an answer or has been passed on, select **Confirm handover** to open **Night shift**, the app's name for the next-shift view. **Night shift** lists actions in due-time order, with untimed actions at the end. Passed-on questions appear below the details for the corresponding action. Show the view to the incoming team on the same device during the handover.

### Static build and tests

Run `npm run build` before previewing the production site, running the browser tests or CLI, or starting the HTTP or MCP server. The build writes the static site to `dist/site/` and compiles the Node.js tools to `dist/src/`. Run `npm run preview` to serve the built site locally. The site uses relative asset paths. The GitHub Actions workflow is configured to publish `dist/site/` on pushes to `main` when Pages is set to use GitHub Actions.

Run `npm test` for the Node.js tests. It compiles the checker and tests automatically. Run `npm run typecheck` for the TypeScript checks.

The Chromium install below is only needed to run the browser tests. If Playwright's required Chromium is already installed, skip the first command. Run the build command if the production build is missing or out of date.

```sh
npx playwright install chromium
npm run build
npm run test:e2e
```

The browser tests serve the production build locally under `/loose-ends/`, the same path GitHub Pages uses.

## Command-line example

The `handover-check` command-line interface (CLI) runs the same checker as the browser. The facility configuration is a JSON file that defines the rooms, staff roles, and event phrases the checker uses. After `npm run build`, use the `check` npm script with the example configuration, shift end, and transcript below.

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

After `npm run build`, configure your MCP client to launch the server from the repository root with this command.

```sh
npm run --silent mcp
```

In an MCP-compatible client, set the working directory to the repository root, the command to `npm`, and the arguments to `["run", "--silent", "mcp"]`. The client communicates over standard input and output (stdio). Pass these three fields to `handover_check`.

- `facility`, a JSON object in the format shown in the example file. Use the example or supply your own configuration in that format. The object contains a `facility_id`, `rooms` with string room IDs and resident nicknames, `staff_roles` with role IDs and alternate phrases, and `event_types`. Each event type lists the phrases to match, its urgency, and the details the checker should look for in `required_slots`. [Example facility JSON](examples/facility.json)
- `shift_end`, an ISO 8601 date and time with a timezone offset, such as `2026-12-12T21:00:00+09:00`. For “at ten” without a.m. or p.m., the checker considers both 10:00 and 22:00 in that offset. It picks the first of those times at or after shift end, so 21:00 gives 22:00 the same day and 23:00 gives 10:00 the next day.
- `transcript`, the English handover text as a string. [Example transcript](examples/01-missing-time.txt)

The tool returns action cards and questions as structured JSON. [MCP server](src/mcp.ts) · [Output JSON Schema](output.schema.json)

## Local HTTP API

After `npm run build`, start the local HTTP server from the repository root.

```sh
npm run http
```

It listens on `127.0.0.1:3000` by default. Send `POST /api/handover-check` with the same three JSON fields as the MCP tool. The HTTP endpoint returns the same cards and questions. The server stores the latest pending cards and questions for each facility and shift end in memory. Restarting clears those results.

To retrieve a saved result, call `GET /api/shift-pending-actions` with both query parameters, `facility_id` from the facility object and the ISO 8601 `shift_end` used in the POST. After posting a check with the example facility and shift above, use this request. The `%2B` preserves the plus sign in the timezone offset.

```sh
curl 'http://127.0.0.1:3000/api/shift-pending-actions?facility_id=demo-shelter&shift_end=2026-12-12T21:00:00%2B09:00'
```

Omit both parameters to retrieve the most recent result. The browser demo runs the checker directly on the device. [HTTP routes](src/http.ts) · [TypeScript library](src/index.ts)

## Limits

- The checker uses rules for configured English phrases and can miss unfamiliar wording. In the browser, a room outside the bundled list leaves a room gap on the card for a recognized event. An unfamiliar staff role can leave a required owner question open. The CLI, HTTP API, and MCP tool accept a custom facility configuration.
- Review the source text and confirm answers yourself. When the checker recognizes clinical wording about medication, dosage, diagnoses, or symptoms such as dizziness, it preserves the original wording and adds a fixed instruction to pass it to the nurse or on-call clinician under the facility's own procedures. Clinical decisions stay with staff.
- Reloading the page resets the browser transcript and answers. The browser has no shared queue, export, or completion tracking. Recording requires on-device English speech recognition and the app has no cloud fallback.

## AI disclosure

Gemini 4 Carbon, Gemini 4 Hydrogen and Grok 4.7 generated candidate ideas for the hackathon. Claude Opus 5.5, GPT-6.2 Sol, Grok 4.7 and Gemini 4 Hydrogen scored the candidates as part of that screening. Gemini 4 Carbon proposed this idea for Loose Ends.

Codex (GPT-6.2 Sol) wrote the code, tests and screenshots. Claude (Opus 5.5) wrote the build instructions and the video script, reviewed the results and made small documentation fixes. The narration is a synthetic voice (Kokoro). Codex (GPT-6.2 Sol) also wrote the README, the Devpost text and the program that renders the demo video from captures of the running app. Gemini 4 Neon suggested readability edits to the Devpost text, and GPT-6.2 Sol and Claude (Opus 5.5) checked them against the original wording. Edits that changed the meaning were not used. AI reviewers (Claude Opus 5.5, DeepSeek V4.1 Flash, Qwen4 35B A3B and Cursor Composer 2.5) read the drafts and flagged unclear parts.

The participant (the person submitting this project) decided to enter, chose to submit the ideas that passed this selection, and is responsible for the final submission.

## License

[MIT](LICENSE)
