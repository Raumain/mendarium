import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { ClientMessage, ErrorMessage } from "@enquete/protocol";
import { Elysia } from "elysia";
import { RoomManager } from "./rooms/manager";
import { handleClientMessage, parseClientMessage } from "./rooms/messages";

const DEFAULT_WEB_DIST_DIR = fileURLToPath(new URL("../../web/dist", import.meta.url));

export function parseRawMessage(raw: unknown): ClientMessage | null {
  if (typeof raw === "string") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
    return parseClientMessage(parsed);
  }
  return parseClientMessage(raw);
}

const INVALID_MESSAGE: ErrorMessage = {
  type: "error",
  code: "INVALID_MESSAGE",
  message: "Message invalide",
};

const TEXT_HEADERS = { "content-type": "text/plain; charset=utf-8" } as const;

function textResponse(status: number, text: string): Response {
  return new Response(text, { status, headers: TEXT_HEADERS });
}

function resolveInside(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\u0000")) {
    return null;
  }
  const candidate = resolve(root, decoded.replace(/^\/+/, ""));
  if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) {
    return null;
  }
  return candidate;
}

function hasFileExtension(pathname: string): boolean {
  const lastSegment = pathname.slice(pathname.lastIndexOf("/") + 1);
  return lastSegment.includes(".");
}

async function serveWeb(request: Request, webDistDir: string): Promise<Response> {
  const root = resolve(webDistDir);
  const { pathname } = new URL(request.url);
  const candidate = resolveInside(root, pathname === "/" ? "/index.html" : pathname);
  const indexPath = resolve(root, "index.html");

  if (candidate !== null && candidate !== indexPath) {
    const file = Bun.file(candidate);
    if (await file.exists()) {
      return new Response(file);
    }
  }

  if (!hasFileExtension(pathname) || pathname === "/") {
    const indexFile = Bun.file(indexPath);
    if (await indexFile.exists()) {
      return new Response(indexFile);
    }
    return textResponse(
      503,
      "Interface web non disponible : lancez `bun run build` pour construire apps/web/dist.",
    );
  }

  return textResponse(404, "Ressource introuvable");
}

interface CreateAppOptions {
  readonly manager?: RoomManager;
  readonly webDistDir?: string;
}

export function createApp(options: CreateAppOptions = {}) {
  const manager = options.manager ?? new RoomManager();
  const webDistDir = options.webDistDir ?? DEFAULT_WEB_DIST_DIR;

  return new Elysia()
    .get("/health", () => ({ status: "ok" }))
    .ws("/ws", {
      message(ws, rawMessage) {
        const message = parseRawMessage(rawMessage);
        if (message === null) {
          ws.send(JSON.stringify(INVALID_MESSAGE));
          return;
        }
        for (const outbound of handleClientMessage(manager, message)) {
          ws.send(JSON.stringify(outbound));
        }
      },
    })
    .get("/*", ({ request }) => serveWeb(request, webDistDir));
}
