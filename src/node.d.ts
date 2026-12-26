import type { IncomingMessage, ServerResponse } from "node:http";
export function toNodeHandler(handler: (request: Request) => Promise<Response>): (req: IncomingMessage, res: ServerResponse, next?: (error?: unknown) => void) => Promise<void>;
