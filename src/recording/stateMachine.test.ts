import { describe, expect, it } from "vitest";
import { transition } from "./stateMachine";

describe("recording state machine", () => {
  it("supports the complete happy path", () => {
    expect(transition("idle", "REQUEST")).toBe("requesting_permissions");
    expect(transition("requesting_permissions", "PERMISSION_GRANTED")).toBe("preview");
    expect(transition("preview", "COUNTDOWN")).toBe("countdown");
    expect(transition("countdown", "START")).toBe("recording");
    expect(transition("recording", "PAUSE")).toBe("paused");
    expect(transition("paused", "RESUME")).toBe("recording");
    expect(transition("recording", "STOP")).toBe("finalizing");
    expect(transition("finalizing", "SAVED")).toBe("completed");
  });

  it("rejects invalid actions", () => {
    expect(() => transition("idle", "STOP")).toThrow("Invalid recording transition");
  });
});

