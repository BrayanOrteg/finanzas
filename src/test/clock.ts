import { mock } from "node:test";

/** Fija "hoy" (hora local, mediodía). Se puede llamar varias veces por test. */
export function setToday(iso: string): void {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date(`${iso}T12:00:00`) });
}
