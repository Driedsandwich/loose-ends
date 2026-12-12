import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function runningDirectly(moduleUrl: string): boolean {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(moduleUrl);
  } catch {
    return false;
  }
}
