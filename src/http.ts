import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { ZodError } from "zod";
import { createHandoverApi } from "./api.js";
import { NAME } from "./config.js";
import { runningDirectly } from "./main.js";

const bodyLimit = 1_048_576;
const facilityId = /^[a-z][a-z0-9_-]{0,63}$/;

class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function respond(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(value));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  if (Number(req.headers["content-length"]) > bodyLimit) {
    req.resume();
    throw new RequestError(413, "Request body is too large");
  }
  const buffers: Buffer[] = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > bodyLimit) {
      req.resume();
      throw new RequestError(413, "Request body is too large");
    }
    buffers.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(buffers).toString("utf8"));
  } catch {
    throw new RequestError(400, "Request body must be JSON");
  }
}

export function createHandoverHttpServer(api = createHandoverApi()) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname === "/api/handover-check") {
        if (req.method !== "POST") {
          res.setHeader("allow", "POST");
          throw new RequestError(405, "Use POST for this endpoint");
        }
        respond(res, 200, api.postHandoverCheck(await readJson(req)));
      } else if (url.pathname === "/api/shift-pending-actions") {
        if (req.method !== "GET") {
          res.setHeader("allow", "GET");
          throw new RequestError(405, "Use GET for this endpoint");
        }
        const facility_id = url.searchParams.get("facility_id");
        const shift_end = url.searchParams.get("shift_end");
        if (facility_id === null && shift_end === null) {
          respond(res, 200, api.getShiftPendingActions());
        } else {
          if (!facility_id || !shift_end || !facilityId.test(facility_id)) {
            throw new RequestError(400, "Supply both facility_id and an ISO 8601 shift_end");
          }
          respond(res, 200, api.getShiftPendingActions({ facility_id, shift_end }));
        }
      } else {
        throw new RequestError(404, "Endpoint not found");
      }
    } catch (error) {
      if (res.destroyed) return;
      if (error instanceof RequestError) {
        respond(res, error.status, { error: error.message });
      } else if (error instanceof ZodError) {
        respond(res, 400, {
          error: "Invalid input",
          issues: error.issues.map(({ path, message }) => ({ path, message })),
        });
      } else {
        respond(res, 500, { error: "Handover request failed" });
      }
    }
  });
}

if (runningDirectly(import.meta.url)) {
  const port = Number(process.env.PORT ?? "3000");
  const server = createHandoverHttpServer();
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    if (address && typeof address !== "string") {
      console.error(NAME + " HTTP server listening on http://127.0.0.1:" + address.port);
    }
  });
}
