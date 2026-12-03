import type { Currency, Movement } from "./database";

type SpendingMovement = Pick<Movement, "type" | "amount" | "currency" | "occurred_at" | "category">;

function daysFrom(date: string, days: number) {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export function weeklySpending(movements: SpendingMovement[], currency: Currency, today: string) {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const start = daysFrom(today, -((weekday + 6) % 7));
  const previousStart = daysFrom(start, -7);
  const previousEnd = daysFrom(today, -7);
  const changes = new Map<string, number>();
  let currentCents = 0;
  let previousCents = 0;
  let comparable = false;

  for (const movement of movements) {
    if (movement.currency !== currency) continue;
    const date = movement.occurred_at.slice(0, 10);
    if (date <= previousEnd) comparable = true;
    if (movement.type !== "expense" && movement.type !== "fee") continue;

    const current = date >= start && date <= today;
    const previous = date >= previousStart && date <= previousEnd;
    if (!current && !previous) continue;

    const cents = Math.round(movement.amount * 100);
    const category = movement.category?.name || (movement.type === "fee" ? "Comisiones" : "Otros");
    if (current) currentCents += cents;
    else previousCents += cents;
    changes.set(category, (changes.get(category) ?? 0) + (current ? cents : -cents));
  }

  const difference = currentCents - previousCents;
  const direction = Math.sign(difference);
  const driver = [...changes]
    .filter(([, change]) => Math.sign(change) === direction && change !== 0)
    .sort(([first, change], [second, other]) => Math.abs(other) - Math.abs(change) || first.localeCompare(second, "es-AR"))[0];

  return {
    current: { start, end: today, amount: currentCents / 100 },
    previous: { start: previousStart, end: previousEnd, amount: previousCents / 100 },
    comparable,
    difference: difference / 100,
    driver: driver ? { category: driver[0], difference: driver[1] / 100 } : undefined,
  };
}
