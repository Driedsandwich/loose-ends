# Working on Loose Ends

Use Node 22 and TypeScript ES modules. Keep the checker in `src/index.ts` and reuse it from the CLI, HTTP API, and MCP tool. The checker should remain deterministic and work with only the inputs passed to it.

Keep sample data invented. For detected clinical content, preserve the transcript text and use the fixed routing note in `src/contracts.ts`. Keep the guardrail tests and the expected example cards and questions up to date when parsing changes.

Run `npm test` and `npm run typecheck` before reporting verification. If the output contract changes, regenerate `output.schema.json` from `handoverOutputSchema` and verify the schema parity test.
