import * as fs from "fs";
import * as path from "path";
import {
  buildUserMessageContent,
  contentToPlainText,
  type ChatMessage,
  type ImageAttachment,
} from "../api/xaiClient";
import { ensureSessionMediaDir, sessionMediaDir } from "../config/paths";
import type { ChatSession, SessionImageThumb, SessionTurn } from "./sessionStore";

const DATA_URL_RE = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i;

/**
 * Persist vision attachments to ~/.grok/grokcode/sessions/<id>/media/
 * so reopening a chat still shows (and can re-send) screenshots.
 * globalState only keeps lightweight fileId references.
 */
export function persistSessionImages(session: ChatSession): void {
  if (!session?.id) {
    return;
  }
  ensureSessionMediaDir(session.id);

  for (let ti = 0; ti < session.turns.length; ti++) {
    const turn = session.turns[ti];
    if (!turn || turn.role !== "user" || !turn.images?.length) {
      continue;
    }
    turn.images = turn.images.map((img, ii) =>
      materializeThumb(session.id, img, `t${ti}-i${ii}`)
    );
  }
}

/**
 * Load data URLs from disk into turn.images for UI + API rehydrate.
 */
export function hydrateSessionImages(session: ChatSession): ChatSession {
  if (!session?.id) {
    return session;
  }
  for (const turn of session.turns) {
    if (turn.role !== "user" || !turn.images?.length) {
      continue;
    }
    turn.images = turn.images.map((img) => hydrateThumb(session.id, img));
  }
  session.apiMessages = rehydrateApiMessages(session);
  return session;
}

/**
 * Strip heavy dataUrls from a clone for globalState persistence.
 * Keeps fileId + name + mime. Call after persistSessionImages.
 */
export function stripDataUrlsForStorage(session: ChatSession): ChatSession {
  const clone: ChatSession = {
    ...session,
    turns: session.turns.map((t) => stripTurnDataUrls(t)),
    apiMessages: session.apiMessages, // caller strips multimodal separately
  };
  return clone;
}

function stripTurnDataUrls(turn: SessionTurn): SessionTurn {
  if (!turn.images?.length) {
    return turn;
  }
  return {
    ...turn,
    images: turn.images.map((img) => ({
      name: img.name || "image",
      fileId: img.fileId,
      mime: img.mime,
      // intentionally no dataUrl in memento
    })),
  };
}

function materializeThumb(
  sessionId: string,
  img: SessionImageThumb,
  fallbackId: string
): SessionImageThumb {
  const name = img.name || "image.png";
  if (img.fileId && !img.dataUrl) {
    // Already on disk
    return { name, fileId: img.fileId, mime: img.mime };
  }
  if (!img.dataUrl) {
    return { name, fileId: img.fileId, mime: img.mime };
  }

  const parsed = parseDataUrl(img.dataUrl);
  if (!parsed) {
    return { name, fileId: img.fileId, mime: img.mime };
  }

  const ext = extFromMime(parsed.mime, name);
  const fileId = sanitizeFileId(img.fileId || `${fallbackId}${ext}`);
  const abs = path.join(ensureSessionMediaDir(sessionId), fileId);
  try {
    fs.writeFileSync(abs, parsed.buffer);
  } catch (err) {
    console.warn("[GrokCode] failed to persist session image", abs, err);
    // Keep dataUrl in-memory path only — storage strip will drop it
    return { name, mime: parsed.mime, dataUrl: img.dataUrl };
  }
  return {
    name,
    fileId,
    mime: parsed.mime,
    dataUrl: img.dataUrl, // keep for live session until save clone strips
  };
}

function hydrateThumb(
  sessionId: string,
  img: SessionImageThumb
): SessionImageThumb {
  if (img.dataUrl) {
    return img;
  }
  if (!img.fileId) {
    return img;
  }
  const abs = path.join(sessionMediaDir(sessionId), sanitizeFileId(img.fileId));
  try {
    if (!fs.existsSync(abs)) {
      return img;
    }
    const buf = fs.readFileSync(abs);
    const mime = img.mime || mimeFromExt(path.extname(abs)) || "image/png";
    return {
      ...img,
      mime,
      dataUrl: `data:${mime};base64,${buf.toString("base64")}`,
    };
  } catch (err) {
    console.warn("[GrokCode] failed to hydrate session image", abs, err);
    return img;
  }
}

/**
 * Rebuild multimodal user content from hydrated turn images so the agent
 * still "sees" past screenshots after session reload.
 */
function rehydrateApiMessages(session: ChatSession): ChatMessage[] {
  const userTurns = session.turns.filter((t) => t.role === "user");
  let userIdx = 0;
  return session.apiMessages.map((m) => {
    if (m.role !== "user") {
      return m;
    }
    const turn = userTurns[userIdx++];
    if (!turn?.images?.length) {
      return m;
    }
    const attachments: ImageAttachment[] = [];
    for (const img of turn.images) {
      if (!img.dataUrl) {
        continue;
      }
      attachments.push({
        dataUrl: img.dataUrl,
        name: img.name,
        mime: img.mime,
      });
    }
    if (!attachments.length) {
      return m;
    }
    let text = contentToPlainText(m.content)
      .replace(/\n*\[\d+ images? attached\]\s*$/i, "")
      .trim();
    // Prefer the user-visible turn text when available
    if (turn.content?.trim()) {
      const turnText = turn.content.trim();
      if (
        !/^Analyze \d+ images?$/i.test(turnText) &&
        !/^Please analyze the attached image/i.test(turnText)
      ) {
        text = turnText;
      }
    }
    return {
      role: "user" as const,
      content: buildUserMessageContent(text, attachments),
    };
  });
}

function parseDataUrl(
  dataUrl: string
): { mime: string; buffer: Buffer } | undefined {
  const m = DATA_URL_RE.exec((dataUrl || "").trim());
  if (!m) {
    return undefined;
  }
  try {
    const mime = m[1];
    const b64 = m[2];
    if (!mime || !b64) {
      return undefined;
    }
    return {
      mime: mime.toLowerCase(),
      buffer: Buffer.from(b64.replace(/\s+/g, ""), "base64"),
    };
  } catch {
    return undefined;
  }
}

function extFromMime(mime: string, name?: string): string {
  const fromName = name ? path.extname(name) : "";
  if (fromName && fromName.length <= 5) {
    return fromName.toLowerCase();
  }
  switch (mime) {
    case "image/jpeg":
    case "image/jpg":
      return ".jpg";
    case "image/webp":
      return ".webp";
    case "image/gif":
      return ".gif";
    case "image/png":
    default:
      return ".png";
  }
}

function mimeFromExt(ext: string): string | undefined {
  switch (ext.toLowerCase()) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    case ".png":
      return "image/png";
    default:
      return undefined;
  }
}

function sanitizeFileId(id: string): string {
  return String(id || "img")
    .replace(/[^\w.-]+/g, "_")
    .slice(0, 120);
}

/** Delete media folder when a session is removed. */
export function deleteSessionMedia(sessionId: string): void {
  const dir = sessionMediaDir(sessionId);
  try {
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup errors
  }
}
