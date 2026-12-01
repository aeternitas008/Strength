import test from "node:test";
import assert from "node:assert/strict";
import "../src/exercises.js";
import "../src/training.js";
import "../src/core.js";
const C = globalThis.StrideCore;
test("calendar handles leap dates, local midnight and day arithmetic", () => {
  assert.equal(C.dateKey(new Date(2026, 10, 18, 0, 1)), "2026-11-18");
  assert.ok(C.validDate("2024-02-29"));
  assert.ok(!C.validDate("2026-02-29"));
  assert.ok(!C.validDate("2026-13-01"));
  assert.equal(C.addDays("2026-12-31", 1), "2027-01-01");
});
test("migration preserves old journal, zero sleep and valid session minutes", () => {
  const s = C.validate({
    checks: {},
    logs: [{ date: "2026-11-18", energy: 3, sleep: 0, mood: "Okay" }],
    library: [],
    sessions: [{ id: "one", date: "2026-11-18", minutes: 8, kind: "movement" }],
    days: "2",
  });
  assert.equal(s.version, 3);
  assert.equal(s.logs[0].sleep, 0);
  assert.equal(s.sessions[0].minutes, 8);
  assert.equal(s.preferences.weekdays.length, 2);
});
test("strict schema rejects invalid extended fields and HTML-injected minutes", () => {
  for (const patch of [
    { sessions: "bad" },
    { events: "bad" },
    { preferences: { place: 7 } },
    { portions: 0 },
    { logs: [{ date: "2026-02-31", energy: 3, mood: "Okay", sleep: 7 }] },
    {
      sessions: [
        {
          id: "x",
          date: "2026-11-18",
          kind: "movement",
          minutes: "<b>bad</b>",
        },
      ],
    },
    {
      library: [{ title: "x", category: "Other", url: "javascript:alert(1)" }],
    },
  ])
    assert.throws(() => C.validate({ ...C.defaults(), ...patch }));
  assert.throws(() =>
    C.validate({
      ...C.defaults(),
      logs: [
        { date: "2026-11-18", energy: 3, sleep: 7 },
        { date: "2026-11-18", energy: 3, sleep: 7 },
      ],
    }),
  );
});
test("schema strips unknown top-level and nested properties", () => {
  const s = C.validate({
    ...C.defaults(),
    unexpected: "ignore",
    preferences: { ...C.defaults().preferences, secret: "no" },
  });
  assert.equal(s.unexpected, undefined);
  assert.equal(s.preferences.secret, undefined);
  assert.deepEqual(C.validate(s), s);
});
test("different time, equipment, location and recent effort affect plan", () => {
  const short = C.adapt({ minutes: 8 }),
    medium = C.adapt({ minutes: 15 }),
    long = C.adapt({ minutes: 40 });
  assert.notDeepEqual(short.exercises, medium.exercises);
  assert.notEqual(long.rounds, short.rounds);
  assert.ok(C.adapt({ place: "Outdoors" }).exercises.includes("walk"));
  assert.ok(C.adapt({ equipment: "Mat" }).exercises.includes("bridge"));
  assert.equal(C.adapt({ energy: 1 }).mode, "Recovery");
  assert.equal(C.adapt({ lastEffort: "Too difficult" }).mode, "Recovery");
});
test("daily settings and dated energy drive one consistent plan", () => {
  const s = C.defaults();
  s.preferences.weekdays = [2];
  s.preferences.energy = 1;
  s.preferences.energyDate = "2026-11-17";
  assert.equal(C.dayPlan(s, "2026-11-18").mode, "Full");
  s.logs.push({ date: "2026-11-18", energy: 1, sleep: 7, mood: "Okay" });
  assert.equal(C.dayPlan(s, "2026-11-18").mode, "Recovery");
  s.daySettings["2026-11-18"] = { mode: "rest", minutes: 8 };
  assert.equal(C.dayPlan(s, "2026-11-18").mode, "Rest");
});
test("summary uses seven calendar days, distinct active dates, real minutes", () => {
  const s = C.defaults();
  s.logs = [
    { date: "2026-11-11", energy: 5 },
    { date: "2026-11-12", energy: 2 },
    { date: "2026-11-18", energy: 4 },
  ];
  s.sessions = [
    { date: "2026-11-18", kind: "movement", minutes: 8, fit: 4 },
    { date: "2026-11-18", kind: "mindfulness", minutes: 1 },
  ];
  const w = C.summary(s, "2026-11-18");
  assert.equal(w.logs, 2);
  assert.equal(w.energy, "3.0");
  assert.equal(w.minutes, 9);
  assert.equal(w.activeDays, 1);
});
test("draft rejects out-of-range index and unknown exercise IDs", () => {
  const s = C.defaults();
  s.draft = {
    id: "d",
    date: "2026-11-18",
    index: 99,
    plan: C.adapt(),
    details: [],
    swaps: {},
  };
  assert.throws(() => C.validate(s));
  s.draft.index = 0;
  s.draft.plan.exercises = ["invalid"];
  assert.throws(() => C.validate(s));
});

test("catalog has valid alternatives and equipment-aware balanced plans", () => {
  const entries = globalThis.StrideExercises;
  assert.ok(Object.keys(entries).length >= 30);
  for (const e of Object.values(entries)) assert.ok(entries[e.swap]);
  for (const equipment of ["None", "Bar", "Bars", "Park"]) {
    const p = C.adapt({ level: "Intermediate", equipment, minutes: 25 });
    for (const id of p.exercises) {
      const needs = entries[id].equipment;
      if (needs === "Bar") assert.ok(["Bar", "Park"].includes(equipment));
      if (needs === "Bars") assert.ok(["Bars", "Park"].includes(equipment));
    }
    const s = C.defaults();
    s.preferences.equipment = equipment;
    s.draft = {
      id: "test",
      date: "2026-11-20",
      plan: p,
      index: 0,
      details: [],
      swaps: {},
    };
    assert.doesNotThrow(() => C.validate(s));
  }
  assert.ok(
    C.adapt({
      level: "Intermediate",
      equipment: "Park",
      minutes: 25,
    }).exercises.includes("pullup"),
  );
  assert.ok(
    C.adapt({
      level: "Intermediate",
      equipment: "Park",
      minutes: 25,
    }).exercises.includes("dip"),
  );
});
