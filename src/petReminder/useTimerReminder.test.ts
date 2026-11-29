import { createElement, useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { finishExpiredTimerInState, startTimerInState } from "../appModel";
import { createInitialState } from "../test/fixtures";
import { useTimerReminder } from "./useTimerReminder";

it.each(["start", "dismiss", "stale", "preview"] as const)("dispatches %s against the matching prepared stage", action => {
  const base = createInitialState();
  base.auth.token = "test";
  const running = startTimerInState(base, "short_break", undefined, base.updatedAt);
  const next = finishExpiredTimerInState(running);
  const stateRef = { current: next };
  const start = vi.fn();
  let click: () => void = () => { throw Error("card was not presented"); };
  function Host() {
    const requested = useRef(false);
    const { expired, controls } = useTimerReminder(next, stateRef, start);
    if (!requested.current) {
      requested.current = true;
      if (action === "preview") controls.preview();
      else expired(running.activeTimer!, next);
    } else if (controls.reminder) {
      const id = controls.reminder.id;
      click = () => controls.act(id, action !== "dismiss");
    }
    return null;
  }
  renderToStaticMarkup(createElement(Host));
  if (action === "stale") stateRef.current = running;
  click();
  expect(start).toHaveBeenCalledTimes(action === "start" ? 1 : 0);
});
