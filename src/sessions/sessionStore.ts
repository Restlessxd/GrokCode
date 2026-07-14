import * as vscode from "vscode";
import { stripImagesFromMessages, type ChatMessage } from "../api/xaiClient";
import {
  deleteSessionMedia,
  hydrateSessionImages,
  persistSessionImages,
  stripDataUrlsForStorage,
} from "./sessionMedia";
import { workspaceScopeId } from "./workspaceScope";

/** Persisted tool card for reload (UI only — API history is separate). */
export interface SessionToolEvent {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: "ok" | "error";
  summary?: string;
  diff?: {
    path: string;
    lines: string[];
    startLine?: number;
    language?: string;
    adds?: number;
    dels?: number;
  };
  preview?: {
    kind: "code" | "text" | "diff";
    path?: string;
    language?: string;
    content?: string;
    startLine?: number;
    diff?: {
      path: string;
      lines: string[];
      startLine?: number;
      language?: string;
      adds?: number;
      dels?: number;
    };
  };
}

/**
 * Interleaved assistant timeline for Claude Code–style restore:
 * thinking → tool → thinking → content …
 */
export type SessionTimelineItem =
  | { kind: "thinking"; text: string }
  | { kind: "tool"; tool: SessionToolEvent }
  | { kind: "content"; text: string };

export interface SessionImageThumb {
  name?: string;
  /**
   * File under ~/.grok/grokcode/sessions/<id>/media/<fileId>
   * Survives reload; dataUrl is rehydrated from disk.
   */
  fileId?: string;
  mime?: string;
  /** In-memory / live preview; not stored in globalState */
  dataUrl?: string;
}

export interface SessionTurn {
  role: "user" | "assistant";
  /** User-visible text (prompt as typed / assistant answer) */
  content: string;
  /** Image thumbnails attached to a user turn (vision) */
  images?: SessionImageThumb[];
  /** Concatenated reasoning (legacy / fallback) */
  reasoning?: string;
  /** Tool calls shown in chat (assistant turns only, legacy flat list) */
  tools?: SessionToolEvent[];
  /** Preferred ordered timeline when available */
  timeline?: SessionTimelineItem[];
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  turns: SessionTurn[];
  /** API history (user/assistant only — no system) */
  apiMessages: ChatMessage[];
  /**
   * Frozen system prompt for this dialogue (base rules + workspace snapshot).
   * Captured once on the first send; reused for the whole session.
   */
  systemPrompt?: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  updatedAt: number;
  createdAt: number;
  preview: string;
}

const SESSIONS_KEY_PREFIX = "grokcode.sessions.v2";
const ACTIVE_KEY_PREFIX = "grokcode.activeSessionId.v2";
const MAX_SESSIONS = 80;

function uuid(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export class SessionStore {
  constructor(private readonly state: vscode.Memento) {}

  /** Current workspace scope (for UI refresh when folders change). */
  currentScopeId(): string {
    return workspaceScopeId();
  }

  list(): SessionSummary[] {
    return this.loadAll()
      .map((s) => ({
        id: s.id,
        title: s.title || "Untitled",
        updatedAt: s.updatedAt,
        createdAt: s.createdAt,
        preview: firstUserPreview(s),
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id: string): ChatSession | undefined {
    const raw = this.loadAll().find((s) => s.id === id);
    if (!raw) {
      return undefined;
    }
    // Deep-ish clone then hydrate images from ~/.grok/grokcode/sessions/<id>/media
    const session: ChatSession = {
      ...raw,
      turns: raw.turns.map((t) => ({
        ...t,
        images: t.images?.map((img) => ({ ...img })),
        tools: t.tools ? [...t.tools] : undefined,
        timeline: t.timeline ? [...t.timeline] : undefined,
      })),
      apiMessages: [...raw.apiMessages],
    };
    return hydrateSessionImages(session);
  }

  getActiveId(): string | undefined {
    return this.state.get<string>(this.activeKey());
  }

  async setActiveId(id: string | undefined): Promise<void> {
    await this.state.update(this.activeKey(), id);
  }

  async create(title = "Untitled"): Promise<ChatSession> {
    const now = Date.now();
    const session: ChatSession = {
      id: uuid(),
      title,
      createdAt: now,
      updatedAt: now,
      turns: [],
      apiMessages: [],
    };
    const all = this.loadAll();
    all.unshift(session);
    await this.persist(trimSessions(all));
    await this.setActiveId(session.id);
    return session;
  }

  async save(session: ChatSession): Promise<void> {
    session.updatedAt = Date.now();

    // 1) Write vision bytes to disk (keeps fileId on live session turns)
    persistSessionImages(session);

    // 2) Build memento-safe copy: no base64 in globalState
    const stored: ChatSession = stripDataUrlsForStorage({
      ...session,
      turns: session.turns.map((t) => ({
        ...t,
        images: t.images?.map((img) => ({ ...img })),
      })),
      apiMessages: stripImagesFromMessages(session.apiMessages),
    });

    if (!stored.title || stored.title === "Untitled") {
      const preview = firstUserPreview(session);
      if (preview) {
        stored.title =
          preview.length > 48 ? preview.slice(0, 48) + "…" : preview;
        session.title = stored.title;
      }
    }

    const all = this.loadAll();
    const idx = all.findIndex((s) => s.id === stored.id);
    if (idx >= 0) {
      all[idx] = stored;
    } else {
      all.unshift(stored);
    }

    // Drop media for sessions that fall off the keep list
    const trimmed = trimSessions(all);
    const kept = new Set(trimmed.map((s) => s.id));
    for (const s of all) {
      if (!kept.has(s.id)) {
        deleteSessionMedia(s.id);
      }
    }

    await this.persist(trimmed);
  }

  async delete(id: string): Promise<void> {
    const all = this.loadAll().filter((s) => s.id !== id);
    await this.persist(all);
    deleteSessionMedia(id);
    if (this.getActiveId() === id) {
      await this.setActiveId(all[0]?.id);
    }
  }

  async rename(id: string, title: string): Promise<void> {
    const session = this.get(id);
    if (!session) {
      return;
    }
    session.title = title.trim() || "Untitled";
    await this.save(session);
  }

  private sessionsKey(): string {
    return `${SESSIONS_KEY_PREFIX}.${workspaceScopeId()}`;
  }

  private activeKey(): string {
    return `${ACTIVE_KEY_PREFIX}.${workspaceScopeId()}`;
  }

  private loadAll(): ChatSession[] {
    const raw = this.state.get<ChatSession[]>(this.sessionsKey(), []);
    return Array.isArray(raw) ? raw : [];
  }

  private async persist(sessions: ChatSession[]): Promise<void> {
    await this.state.update(this.sessionsKey(), sessions);
  }
}

function firstUserPreview(s: ChatSession): string {
  const user = s.turns.find((t) => t.role === "user");
  if (!user) {
    return "";
  }
  let text = user.content?.trim().replace(/\s+/g, " ") ?? "";
  if (!text && user.images?.length) {
    text = `[${user.images.length} image${user.images.length === 1 ? "" : "s"}]`;
  }
  return text;
}

function trimSessions(all: ChatSession[]): ChatSession[] {
  return all
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_SESSIONS);
}
