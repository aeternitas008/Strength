import test from "node:test";
import assert from "node:assert/strict";
import "../src/exercises.js";
import "../src/training.js";
import "../src/core.js";
import { boot, settle } from "./helpers.mjs";
const C = StrideCore;
const metric = (id, date, value, name = "Бег", unit = "км", note = "") => ({
  id,
  date,
  name,
  unit,
  value,
  note,
});
const session = (id, date, kind = "movement", minutes = 10) => ({
  id,
  date,
  kind,
  minutes,
});
const change = async (b, id, value) => {
  const el = b.w.document.getElementById(id);
  assert.ok(el, id);
  el.value = value;
  el.dispatchEvent(new b.w.Event("change", { bubbles: true }));
  await settle();
};

test("progress ranges cover leap days, all records and validated custom dates", () => {
  const s = C.defaults();
  s.metrics.push(metric("m", "2024-01-01", 0));
  s.sessions.push(session("future", "2027-01-01"));
  assert.deepEqual(C.progressRange(s, { period: 7 }, "2024-03-01"), {
    start: "2024-02-24",
    end: "2024-03-01",
  });
  assert.deepEqual(C.progressRange(s, { period: "0" }, "2026-12-01"), {
    start: "2024-01-01",
    end: "2026-12-01",
  });
  for (const [start, end] of [
    ["2026-02-30", "2026-03-01"],
    ["2026-12-02", "2026-12-01"],
    ["2026-12-01", "2026-12-02"],
  ])
    assert.throws(() =>
      C.progressRange(s, { period: "custom", start, end }, "2026-12-01"),
    );
  const range = C.progressRange(
    s,
    { period: "custom", start: "2026-03-07", end: "2026-03-10" },
    "2026-12-01",
  );
  assert.equal(C.progressSummary(s, range).calendarDays, 4);
});

test("progress counts distinct active days, real weekday denominators and recorded zero sleep", () => {
  const s = C.defaults();
  s.sessions = [
    session("a", "2026-11-23"),
    session("b", "2026-11-23"),
    session("c", "2026-11-24", "mindfulness", 3),
    session("old", "2026-11-22"),
  ];
  s.logs = [
    { date: "2026-11-23", energy: 2, sleep: 0 },
    { date: "2026-11-24", energy: 4, sleep: 8 },
  ];
  const range = { start: "2026-11-23", end: "2026-12-01" };
  const report = C.progressSummary(s, range);
  assert.equal(report.calendarDays, 9);
  assert.equal(report.activeDays, 2);
  assert.equal(report.movementMinutes, 20);
  assert.equal(report.pauseMinutes, 3);
  assert.equal(report.energy, 3);
  assert.equal(report.sleep, 4);
  assert.deepEqual(
    report.weekdays.map((d) => [d.days, d.active]),
    [
      [2, 1],
      [2, 1],
      [1, 0],
      [1, 0],
      [1, 0],
      [1, 0],
      [1, 0],
    ],
  );
  const movement = C.progressSummary(s, range, { kind: "movement" });
  assert.equal(movement.activeDays, 1);
  assert.equal(movement.pauseMinutes, 0);
  assert.equal(movement.logs.length, 2);
});

test("metric groups separate tuple collisions and units; zero is a value, missing dates are not", () => {
  const s = C.defaults(),
    range = { start: "2026-11-01", end: "2026-11-30" };
  s.metrics = [
    metric("a", "2026-11-01", 0),
    metric("b", "2026-11-30", 6),
    metric("c", "2026-11-30", 20, "Бег", "мин"),
    metric("d", "2026-11-02", 1, "A · B", "C"),
    metric("e", "2026-11-02", 2, "A", "B · C"),
    metric("old", "2026-10-31", 99),
  ];
  const report = C.progressSummary(s, range);
  assert.equal(report.groups.length, 4);
  assert.equal(report.groups[0].average, 3);
  assert.equal(report.groups[0].min, 0);
  assert.equal(report.groups[0].change, 6);
  assert.equal(report.groups[0].rows.length, 2);
  assert.equal(
    C.progressSummary(s, range, { metric: C.metricKey(s.metrics[2]) }).metrics
      .length,
    1,
  );
  assert.equal(C.progressSummary(C.defaults(), range).energy, null);
});

test("energy chart retains empty intervals with bounded size over a long history", () => {
  const buckets = C.energyBuckets(
    [
      { date: "2026-11-30", energy: 2 },
      { date: "2026-12-01", energy: 4 },
    ],
    { start: "2026-11-30", end: "2026-12-02" },
  );
  assert.deepEqual(
    buckets.map((b) => b.value),
    [2, 4, null],
  );
  const long = C.energyBuckets([], { start: "2000-01-01", end: "2026-12-01" });
  assert.ok(long.length <= 14);
  assert.equal(long[0].start, "2000-01-01");
  assert.equal(long.at(-1).end, "2026-12-01");
});

test("CSV preserves zero, quotes, semicolons and newlines and neutralizes formula cells", () => {
  const csv = C.metricsCSV([
    metric(
      "m",
      "2026-12-01",
      0,
      'Бег; "утро"',
      "км",
      ' \t=HYPERLINK("bad")\nстрока',
    ),
  ]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('"Бег; ""утро"""'));
  assert.ok(csv.includes(';"0";"км";'));
  assert.ok(csv.includes('"\' \t=HYPERLINK(""bad"")\nстрока"'));
});

test("progress filters survive reload per account without modifying cloud journal", async () => {
  const b = await boot();
  await b.route("progress");
  await change(b, "history-period", "365");
  await change(b, "progress-kind", "movement");
  const saved = b.w.localStorage.getItem("stride-progress:test-a");
  const stateBefore = JSON.stringify(b.state());
  const reload = await boot({ storage: { "stride-progress:test-a": saved } });
  await reload.route("progress");
  assert.equal(reload.w.document.querySelector("#history-period").value, "365");
  assert.equal(
    reload.w.document.querySelector("#progress-kind").value,
    "movement",
  );
  const other = await boot({
    user: "test-b",
    storage: { "stride-progress:test-a": saved },
  });
  await other.route("progress");
  assert.equal(other.w.document.querySelector("#history-period").value, "30");
  assert.equal(other.w.document.querySelector("#progress-kind").value, "");
  assert.equal(JSON.stringify(b.state()), stateBefore);
  assert.deepEqual(b.errors, []);
  for (const instance of [b, reload, other]) instance.dom.window.close();
});

test("invalid custom dates leave the applied range unchanged and report an inline error", async () => {
  const b = await boot();
  await b.route("progress");
  await change(b, "history-period", "custom");
  const previous = b.w.localStorage.getItem("stride-progress:test-a");
  b.w.document.querySelector("#progress-start").value = "2026-11-30";
  b.w.document.querySelector("#progress-end").value = "2026-11-01";
  await b.click('[data-action="progress-apply"]');
  assert.ok(
    b.w.document
      .querySelector("#progress-error")
      .textContent.includes("Проверьте период"),
  );
  assert.equal(b.w.localStorage.getItem("stride-progress:test-a"), previous);
  b.dom.window.close();
});

test("quick metric entry uses today's date, blank value and new ID; deletion can be undone", async () => {
  const b = await boot();
  await b.route("progress");
  await b.click('[data-action="metric-edit"]');
  assert.equal(b.w.document.querySelector("#f-value").value, "");
  await b.submit({ name: " Бег ", value: 0, unit: " км ", note: "Первый" });
  const original = b.state().metrics[0];
  assert.equal(original.name, "Бег");
  assert.equal(original.unit, "км");
  assert.equal(original.value, 0);
  assert.equal(b.w.document.querySelectorAll(".metric-chart circle").length, 1);
  await b.click('[data-action="metric-repeat"]');
  assert.equal(b.w.document.querySelector("#f-name").value, "Бег");
  assert.equal(b.w.document.querySelector("#f-unit").value, "км");
  assert.equal(
    b.w.document.querySelector("#f-date").value,
    b.w.StrideCore.dateKey(),
  );
  assert.equal(b.w.document.querySelector("#f-value").value, "");
  assert.equal(b.w.document.querySelector("#f-note").value, "");
  await b.submit({ value: "" });
  assert.ok(b.w.document.querySelector("#form-error").textContent);
  assert.equal(b.state().metrics.length, 1);
  await b.submit({ value: 4 });
  assert.equal(b.state().metrics.length, 2);
  assert.notEqual(b.state().metrics[1].id, original.id);
  await b.click(`[data-action="metric-delete"][data-id="${original.id}"]`);
  assert.equal(b.state().metrics.length, 1);
  await b.click('[data-action="undo"]');
  assert.equal(b.state().metrics.length, 2);
  assert.deepEqual(b.errors, []);
  b.dom.window.close();
});

test("a day outside analytics range still shows its sessions for editing", async () => {
  const s = C.defaults();
  s.onboarded = true;
  s.sessions = [session("old", C.addDays(C.dateKey(), -60))];
  const b = await boot({ cloud: s });
  await b.route("progress");
  await change(b, "history-period", "7");
  await change(b, "history-date", s.sessions[0].date);
  assert.ok(
    b.w.document.querySelector('[data-action="edit-session"][data-id="old"]'),
  );
  b.dom.window.close();
});

test("same-day results retain entry order for the last value and change", () => {
  const s = C.defaults();
  s.metrics = [
    metric("z-first", "2026-12-01", 0),
    metric("a-second", "2026-12-01", 4),
  ];
  const group = C.progressSummary(s, { start: "2026-12-01", end: "2026-12-01" })
    .groups[0];
  assert.equal(group.rows.at(-1).value, 4);
  assert.equal(group.change, 4);
});

test("CSV download respects selected metric and custom range", async () => {
  const s = C.defaults();
  s.onboarded = true;
  s.metrics = [
    metric("old", "2026-10-01", 10),
    metric("m", "2026-11-02", 0),
    metric("minutes", "2026-11-02", 20, "Бег", "мин"),
  ];
  const b = await boot({ cloud: s });
  await b.route("progress");
  await change(b, "history-period", "custom");
  b.w.document.querySelector("#progress-start").value = "2026-11-01";
  b.w.document.querySelector("#progress-end").value = "2026-11-30";
  await b.click('[data-action="progress-apply"]');
  await change(b, "progress-metric", C.metricKey(s.metrics[1]));
  assert.equal(b.w.document.querySelectorAll(".metric-group").length, 1);
  let content, filename;
  b.w.Blob = class {
    constructor(parts) {
      content = parts.join("");
    }
  };
  b.w.URL.createObjectURL = () => "blob:preview";
  b.w.HTMLAnchorElement.prototype.click = function () {
    filename = this.download;
  };
  await b.click('[data-action="metrics-csv"]');
  assert.equal(content.split("\r\n").length, 2);
  assert.ok(content.includes('"0"'));
  assert.ok(!content.includes('"20"'));
  assert.ok(!content.includes("2026-10-01"));
  assert.equal(filename, "stride-metrics-2026-11-01-2026-11-30.csv");
  await b.click('[data-action="metric-repeat"]');
  await b.submit({ value: 5 });
  assert.ok(
    b.w.document
      .querySelector("#toast")
      .textContent.includes("вне выбранного периода"),
  );
  assert.equal(b.state().metrics.length, 4);
  b.dom.window.close();
});

test("deleting the account journal also clears its saved analytics filters", async () => {
  const b = await boot();
  await b.route("progress");
  await change(b, "history-period", "90");
  b.w.localStorage.setItem("stride-progress:other", '{"period":"365"}');
  await b.drain();
  await b.route("settings");
  await b.click('[data-action="delete-data"]');
  await b.submit({ confirm: "УДАЛИТЬ" });
  assert.equal(b.w.localStorage.getItem("stride-progress:test-a"), null);
  assert.ok(b.w.localStorage.getItem("stride-progress:other"));
  await b.route("progress");
  assert.equal(b.w.document.querySelector("#history-period").value, "30");
  b.dom.window.close();
});
