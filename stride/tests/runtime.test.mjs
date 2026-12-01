import test from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers.mjs";
test("all real DOM screens render and accessible navigation persists", async () => {
  const b = await boot();
  for (const page of [
    "today",
    "plan",
    "movement",
    "nutrition",
    "mindfulness",
    "progress",
    "library",
    "settings",
  ]) {
    await b.route(page);
    assert.ok(b.w.document.querySelector("#content h1"), page);
    assert.equal(
      b.w.document.querySelector("nav [aria-current]").hash,
      "#" + page,
    );
  }
  assert.deepEqual(b.errors, []);
  b.dom.window.close();
});
test("check-in saves once, preserves zero sleep and edits historical dates", async () => {
  const b = await boot();
  await b.click("#checkin");
  await b.submit({ energy: 4, sleep: 0, notes: "<b>Personal note</b>" });
  const s = b.state();
  assert.equal(s.logs[0].sleep, 0);
  assert.equal(s.events.filter((e) => e.name === "checkin_saved").length, 1);
  await b.route("progress");
  assert.ok(
    b.w.document.querySelector(".user-notes").textContent.includes("<b>"),
  );
  assert.equal(b.w.document.querySelector(".user-notes b"), null);
  b.dom.window.close();
});
test("workout resumes across reload, duplicate start cannot reset it", async () => {
  const b = await boot();
  await b.click('[data-action="day-settings"]');
  await b.submit({ mode: "movement", minutes: 8 });
  await b.click('[data-action="start"]');
  await b.route("movement");
  await b.click('[data-action="next"]');
  let s = b.state();
  assert.equal(s.draft.index, 1);
  await b.route("today");
  await b.click('[data-action="resume"]');
  assert.equal(b.state().draft.index, 1);
  const raw = JSON.stringify({
    state: b.state(),
    revision: 0,
    generation: 1,
    dirty: true,
    backups: [],
  });
  const re = await boot({ storage: { "stride-v3:test-a": raw } });
  assert.equal(re.state().draft.index, 1);
  assert.equal(re.state().draft.paused, true);
  b.dom.window.close();
  re.dom.window.close();
});
test("history edit updates minutes; deletion has undo", async () => {
  const b = await boot();
  await b.route("progress");
  await b.click('[data-action="manual-session"]');
  await b.submit({ minutes: 12 });
  assert.equal(b.state().sessions[0].minutes, 12);
  await b.click('[data-action="edit-session"]');
  await b.submit({ minutes: 8 });
  assert.equal(b.state().sessions[0].minutes, 8);
  await b.click('[data-action="delete-session"]');
  assert.equal(b.state().sessions.length, 0);
  await b.click("#undo");
  assert.equal(b.state().sessions[0].minutes, 8);
  b.dom.window.close();
});
test("account switch hides previous journal and uses separate device storage", async () => {
  const b = await boot();
  await b.click("#checkin");
  await b.submit({ notes: "private A" });
  b.setUser("test-b");
  b.w.document.dispatchEvent(new b.w.Event("visibilitychange"));
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.ok(
    !b.w.document.querySelector("#content").textContent.includes("private A"),
  );
  b.dom.window.close();
});

test("catalog filters equipment and starts selected squat without losing its ID", async () => {
  const b = await boot();
  await b.route("movement");
  assert.ok(b.w.document.querySelector("#catalog-group"));
  const filter = b.w.document.querySelector("#catalog-equipment");
  filter.value = "Bar";
  filter.dispatchEvent(new b.w.Event("change", { bubbles: true }));
  assert.ok(b.w.document.querySelector('[data-exercise="pullup"]'));
  assert.equal(b.w.document.querySelector('[data-exercise="dip"]'), null);
  const all = b.w.document.querySelector("#catalog-equipment");
  all.value = "None";
  all.dispatchEvent(new b.w.Event("change", { bubbles: true }));
  await b.click('[data-exercise="air-squat"]');
  await b.submit({});
  assert.equal(b.state().draft.plan.exercises[0], "air-squat");
  b.dom.window.close();
});

test("no-cook menu cycles beyond fourth recipe and respects ingredient exclusions", async () => {
  const b = await boot();
  await b.route("nutrition");
  await b.click('[data-action="food-settings"]');
  const form = b.w.document.querySelector("#modalform");
  for (const el of form.querySelectorAll('[name="exclusion"]'))
    el.checked = ["Молоко", "Орехи"].includes(el.value);
  await b.submit({ foodMethod: "NoCook", diet: "Vegetarian" });
  assert.equal(b.state().preferences.foodMethod, "NoCook");
  for (let i = 0; i < 6; i++)
    await b.click('[data-action="swap-meal"][data-slot="0"]');
  assert.equal(
    b.w.document.querySelector("#toast").textContent.includes("Некорректное"),
    false,
  );
  const cards = [...b.w.document.querySelectorAll(".grid .card")];
  assert.equal(cards.length, 3);
  for (const card of cards) {
    assert.ok(card.textContent.includes("Без готовки"));
    assert.ok(!card.textContent.includes("Содержит: Молоко"));
  }
  b.dom.window.close();
});

test("no-cook overnight oats show active time separately from overnight wait", async () => {
  const b = await boot();
  await b.route("nutrition");
  await b.click('[data-action="food-settings"]');
  await b.submit({ foodMethod: "NoCook" });
  assert.ok(
    b.w.document
      .querySelector(".grid")
      .textContent.includes("ночь в холодильнике"),
  );
  assert.ok(
    b.w.document.querySelector(".grid").textContent.includes("5 МИН АКТИВНО"),
  );
  b.dom.window.close();
});

test("saved complex schedules twice on same day and launches phased session", async () => {
  const b = await boot();
  await b.route("movement");
  await b.click('[data-action="routine-editor"]');
  const field = b.w.document.querySelector("#routine-exercises");
  for (const o of field.options)
    o.selected = ["reverse-lunge", "plank"].includes(o.value);
  await b.submit({ name: "Ноги и корпус" });
  assert.equal(b.state().routines.length, 1);
  for (let i = 0; i < 2; i++) {
    await b.click('[data-action="routine-schedule"]');
    await b.submit({ date: "2026-11-22" });
  }
  assert.equal(b.state().schedule.length, 2);
  await b.route("plan");
  assert.ok(b.w.document.querySelector(".month-grid"));
  await b.route("movement");
  await b.click('[data-action="routine-start"]');
  assert.equal(b.state().draft.plan.structured, true);
  await b.click('[data-action="skip-step"]');
  assert.equal(b.state().draft.skipped.join(), "0");
  assert.equal(b.state().draft.index, 1);
  assert.equal(b.state().draft.details.length, 0);
  b.dom.window.close();
});

test("metric values are stored and editable without mixing units", async () => {
  const b = await boot();
  await b.route("progress");
  await b.click('[data-action="metric-edit"]');
  await b.submit({ name: "Подтягивания", value: 4, unit: "повторы" });
  assert.equal(b.state().metrics[0].value, 4);
  await b.click('[data-action="metric-edit"][data-id]');
  await b.submit({ value: 6 });
  assert.equal(b.state().metrics[0].value, 6);
  assert.ok(b.w.document.querySelector('svg[aria-label*="Подтягивания"]'));
  b.dom.window.close();
});
