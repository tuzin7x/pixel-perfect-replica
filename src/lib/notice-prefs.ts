import { DEFAULT_NOTICE_PREFS, type NoticeMode, type NoticePrefs } from "@/lib/engine/notice-throttle";

/** Per-browser choice for the on-screen notices (a viewer convenience; the bell keeps everything). */
const KEY = "7x-notice-prefs-v1";
export const NOTICE_PREFS_EVENT = "7x-notice-prefs";

export function readNoticePrefs(): NoticePrefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "null");
    const mode: NoticeMode = p?.mode === "importantes" || p?.mode === "desligado" ? p.mode : "todos";
    return { mode, muteUntil: Number(p?.muteUntil) || 0 };
  } catch { return DEFAULT_NOTICE_PREFS; }
}
export function writeNoticePrefs(p: NoticePrefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
  try { window.dispatchEvent(new Event(NOTICE_PREFS_EVENT)); } catch { /* no window */ }
}
export const muteNoticesFor = (ms: number) => writeNoticePrefs({ ...readNoticePrefs(), muteUntil: Date.now() + ms });
