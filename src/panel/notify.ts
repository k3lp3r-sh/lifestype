import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import type { Alert } from "./insights";

// Windows notifications for new alerts. Each alert id is sent once (ids encode
// the break date / neglect week), and a batch becomes one notification.
const KEY = "lifestype-notified";

function sentIds(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

async function canNotify(): Promise<boolean> {
  if (await isPermissionGranted()) return true;
  return (await requestPermission()) === "granted";
}

// Send a notification at most once per id per day (reminders).
const REMIND_KEY = "lifestype-reminded";
export async function notifyOncePerDay(id: string, day: string, title: string, body: string): Promise<void> {
  let store: { day: string; ids: string[] } = { day, ids: [] };
  try {
    const raw = JSON.parse(localStorage.getItem(REMIND_KEY) ?? "null");
    if (raw?.day === day) store = raw;
  } catch {
    /* fresh store */
  }
  if (store.ids.includes(id) || !(await canNotify())) return;
  sendNotification({ title, body });
  store.ids.push(id);
  localStorage.setItem(REMIND_KEY, JSON.stringify(store));
}

export async function notifyNewAlerts(alerts: Alert[]): Promise<void> {
  const sent = sentIds();
  const fresh = alerts.filter((a) => !sent.has(a.id));
  if (!fresh.length) return;

  if (!(await canNotify())) return;

  if (fresh.length === 1) {
    sendNotification({ title: fresh[0].title, body: fresh[0].detail });
  } else {
    const broken = fresh.filter((a) => a.kind === "broken").length;
    const neglected = fresh.length - broken;
    const parts = [broken && `${broken} streak${broken > 1 ? "s" : ""} broken`, neglected && `${neglected} habit${neglected > 1 ? "s" : ""} off track for 2+ weeks`];
    sendNotification({ title: parts.filter(Boolean).join(" · "), body: fresh.map((a) => a.title).join("\n") });
  }
  // Keep only ids that are still live, so the store doesn't grow forever.
  const live = new Set(alerts.map((a) => a.id));
  localStorage.setItem(KEY, JSON.stringify([...sent].filter((id) => live.has(id)).concat(fresh.map((a) => a.id))));
}
