import test from "node:test";
import assert from "node:assert/strict";
import "../src/exercises.js";
import "../src/training.js";
import "../src/core.js";
const C = StrideCore,
  T = StrideTraining;
test("structured queue has three phases, once-only warmup, sides and round rests", () => {
  const p = {
    duration: 15,
    rounds: 2,
    mode: "Full",
    place: "Home",
    exercises: ["reverse-lunge", "plank"],
    structured: true,
    restSeconds: 45,
    roundRest: 90,
  };
  const q = T.steps(p);
  assert.equal(q[0].phase, "warmup");
  assert.equal(q.at(-1).phase, "cooldown");
  assert.equal(q.filter((x) => x.phase === "warmup").length, 3);
  assert.equal(q.filter((x) => x.exercise === "reverse-lunge").length, 4);
  assert.equal(q.filter((x) => x.exercise === "plank").length, 2);
  assert.ok(q.some((x) => x.side === "Левая"));
  assert.ok(q.some((x) => x.side === "Правая"));
  assert.equal(q.find((x) => x.exercise === "plank").seconds, 15);
});
test("routines, multiple appointments and dated numeric metrics roundtrip", () => {
  const s = C.defaults();
  s.routines = [
    { id: "r", name: "Комплекс", plan: { ...C.adapt(), structured: true } },
  ];
  s.schedule = [
    { id: "one", date: "2026-11-22", routineId: "r" },
    { id: "two", date: "2026-11-22", routineId: "r" },
  ];
  s.metrics = [
    {
      id: "m",
      date: "2026-11-22",
      name: "Подтягивания",
      unit: "повторы",
      value: 5,
      note: "Спокойно",
    },
  ];
  assert.equal(C.validate(s).schedule.length, 2);
  assert.equal(C.validate(s).metrics[0].value, 5);
  s.metrics[0].value = "<script>";
  assert.throws(() => C.validate(s));
});
test("program reduces familiarization and fourth-week volume without increasing user level", () => {
  const s = C.defaults();
  s.program = "split";
  s.programStart = "2026-11-23";
  s.preferences.weekdays = [0, 2, 4];
  s.preferences.minutes = 40;
  const first = C.dayPlan(s, "2026-11-23"),
    second = C.dayPlan(s, "2026-11-30"),
    fourth = C.dayPlan(s, "2026-12-14");
  assert.ok(first.rounds < second.rounds);
  assert.ok(fourth.rounds < second.rounds);
  assert.equal(s.level, "Beginner");
  assert.equal(first.focus, "legs");
});
