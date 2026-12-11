import { apiUrl } from "./apiUrl";
import { createTurnId } from "./turnId";

type TimingEventName = "waiting_started" | "first_visible" | "generation_finished" |
  "display_finished" | "pause_started" | "pause_finished" | "hidden" | "visible" | "interrupted" | "error";

type TimingPayload = {
  session_token: number;
  turn_id: string;
  round_number: number;
  sequence: number;
  status: "waiting" | "displaying" | "completed" | "interrupted" | "error";
  sent_at: string;
  first_visible_ms: number | null;
  generation_finished_ms: number | null;
  display_finished_ms: number | null;
  planned_delay_ms: number;
  char_interval_ms: number;
  events: { name: TimingEventName; elapsed_ms: number }[];
};

const QUEUE_KEY = "experiment_reply_timing_queue";
function pending(): Record<string, TimingPayload> {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || "{}"); }
  catch { return {}; }
}
function save(queue: Record<string, TimingPayload>) {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(queue)); } catch { /* best effort */ }
}
async function deliver(payload: TimingPayload) {
  const key = payload.session_token + ":" + payload.turn_id;
  try {
    const response = await fetch(apiUrl("/api/events/reply-timing"), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload), keepalive: true,
    });
    if (!response.ok) return;
    const queue = pending();
    if (queue[key]?.sequence === payload.sequence) {
      delete queue[key];
      save(queue);
    }
  } catch { /* retained locally for retry on the next visit */ }
}
export function retryReplyTimings() {
  Object.values(pending()).forEach((payload) => void deliver(payload));
}

export class ReplyTimingTracker {
  readonly key: string;
  readonly started = performance.now();
  private payload: TimingPayload;
  private lastVisibleMs: number | null = null;
  private terminal = false;

  constructor(session: number, round: number, key: string, delay: number, interval: number) {
    this.key = key;
    this.payload = {
      session_token: session, turn_id: createTurnId(), round_number: round,
      sequence: 0, status: "waiting", sent_at: new Date().toISOString(),
      first_visible_ms: null, generation_finished_ms: null, display_finished_ms: null,
      planned_delay_ms: delay, char_interval_ms: interval, events: [],
    };
    this.mark("waiting_started");
  }
  mark(name: TimingEventName, elapsed = performance.now() - this.started) {
    if (this.terminal) return;
    // Excessive visibility changes should not prevent a completion report.
    if (this.payload.events.length < 190 || name === "display_finished" || name === "error" || name === "interrupted") {
      this.payload.events.push({ name, elapsed_ms: elapsed });
    }
    if (name === "first_visible") {
      this.payload.first_visible_ms = elapsed;
      this.payload.status = "displaying";
    }
    if (name === "generation_finished") this.payload.generation_finished_ms = elapsed;
    if (name === "display_finished") {
      this.payload.display_finished_ms = elapsed;
      this.payload.status = "completed";
      this.terminal = true;
    }
    if (name === "error" || name === "interrupted") {
      this.payload.status = name;
      this.terminal = true;
    }
    this.payload.sequence++;
    const snapshot = JSON.parse(JSON.stringify(this.payload)) as TimingPayload;
    const queue = pending();
    queue[snapshot.session_token + ":" + snapshot.turn_id] = snapshot;
    save(queue);
    void deliver(snapshot);
  }
  rendered() {
    if (this.terminal) return;
    const elapsed = performance.now() - this.started;
    this.lastVisibleMs = elapsed;
    if (this.payload.first_visible_ms === null) this.mark("first_visible", elapsed);
  }
  complete() {
    if (this.lastVisibleMs !== null) this.mark("display_finished", this.lastVisibleMs);
  }
}
