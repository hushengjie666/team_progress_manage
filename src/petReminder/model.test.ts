import { expect, it } from "vitest";
import { createInitialState } from "../test/fixtures";
import { finishExpiredTimerInState, startTimerInState } from "../appModel";
import { DAY, emptyPet } from "../focusPet/model";
import { expirationReminder, reminderPet } from "./model";

it("ties the action to the prepared session and respects the popup preference", () => {
  const base = createInitialState();
  const state = startTimerInState(base, "focus", base.tasks[0].id, base.updatedAt);
  const timer = state.activeTimer!;
  const next = finishExpiredTimerInState(state);
  expect(expirationReminder(timer, next)).toMatchObject({
    id: timer.sessionId, preparedId: next.activeTimer!.sessionId, nextMode: "short_break", task: base.tasks[0].title,
  });
  expect(expirationReminder(timer, state)).toBeNull();
  next.settings.timerEndPopupEnabled = false;
  expect(expirationReminder(timer, next)).toBeNull();
});

it("uses only a living companion's portrait and equipped items", () => {
  const now = Date.now();
  const state = emptyPet();
  expect(reminderPet(state, now)).toBeUndefined();
  state.pet = { name: "团团", species: "penguin", born: now, hungryAt: now + DAY };
  state.wearing = { head: "beret", body: "vest", charm: "bell" };
  expect(reminderPet(state, now)).toEqual({ name: "团团", species: "penguin", wearing: state.wearing });
  expect(reminderPet(state, now + 4 * DAY)).toBeUndefined();
});
