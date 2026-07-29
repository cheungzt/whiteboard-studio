import type { RecordingStatus } from "../types";

export type RecordingEvent =
  | "REQUEST"
  | "PERMISSION_GRANTED"
  | "COUNTDOWN"
  | "START"
  | "PAUSE"
  | "RESUME"
  | "STOP"
  | "SAVED"
  | "RESET"
  | "FAIL";

const transitions: Record<RecordingStatus, Partial<Record<RecordingEvent, RecordingStatus>>> = {
  idle: { REQUEST: "requesting_permissions", FAIL: "error" },
  requesting_permissions: { PERMISSION_GRANTED: "preview", FAIL: "error", RESET: "idle" },
  preview: { COUNTDOWN: "countdown", RESET: "idle", FAIL: "error" },
  countdown: { START: "recording", RESET: "preview", FAIL: "error" },
  recording: { PAUSE: "paused", STOP: "finalizing", FAIL: "error" },
  paused: { RESUME: "recording", STOP: "finalizing", FAIL: "error" },
  finalizing: { SAVED: "completed", FAIL: "error" },
  completed: { RESET: "preview", COUNTDOWN: "countdown", FAIL: "error" },
  error: { RESET: "idle", REQUEST: "requesting_permissions" },
};

export function transition(status: RecordingStatus, event: RecordingEvent): RecordingStatus {
  const next = transitions[status][event];
  if (!next) throw new Error(`Invalid recording transition: ${status} -> ${event}`);
  return next;
}

