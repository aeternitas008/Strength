import test from "node:test";
import assert from "node:assert/strict";
import "../src/exercises.js";
import "../src/training.js";
import "../src/core.js";
import "../src/illustrations.js";
import { boot, settle } from "./helpers.mjs";
const E = StrideExercises,
  T = StrideTraining,
  C = StrideCore;

test("expanded catalog represents all 103 Movement exercises with usable alternatives and diagrams", () => {
  const movement = new Set(
    Object.values(E)
      .map((e) => e.movementId)
      .filter(Boolean),
  );
  assert.equal(movement.size, 103);
  for (const id of [
    "row",
    "cat",
    "hip",
    "bandPull",
    "miniBandSteps",
    "bandCurl",
    "waterWalk",
    "steadySwim",
    "runMarch",
    "gentleHill",
    "backBreath",
  ])
    assert.ok(movement.has(id), id);
  assert.equal(Object.keys(E).length, 117);
  for (const [id, e] of Object.entries(E)) {
    assert.ok(e.name && e.cue && e.reps, id);
    assert.ok(E[e.swap] && e.swap !== id, id + " alternative");
    const picture = StrideIllustration(id);
    assert.ok(
      picture.includes("<svg") &&
        picture.includes("<title>") &&
        picture.includes("figcaption"),
      id,
    );
    assert.ok(!picture.includes("undefined") && !picture.includes("NaN"), id);
    assert.ok(
      picture.includes("translate(10 15)") &&
        picture.includes("translate(300 15)"),
      id + " two positions",
    );
  }
});

test("new timed and bilateral exercises work in standalone plans and roundtrip through journal validation", () => {
  const p = {
    ...C.adapt(),
    exercises: ["movement-back-breath", "movement-hip"],
    rounds: 2,
    structured: false,
  };
  const steps = T.steps(p);
  assert.equal(steps.length, 6);
  assert.equal(steps[0].seconds, 90);
  assert.equal(steps[1].seconds, 20);
  assert.equal(steps[1].side, "Левая");
  assert.equal(steps[2].side, "Правая");
  assert.equal(T.prescription("movement-easy-continuous").seconds, 480);
  const s = C.defaults();
  s.routines = [{ id: "new", name: "Растяжка", plan: p }];
  s.draft = { id: "d", date: C.dateKey(), plan: p, index: 5 };
  assert.equal(C.validate(s).draft.index, 5);
  assert.deepEqual(C.validate(s).routines[0].plan.exercises, p.exercises);
  // Existing unstructured queues keep their step count and dose on reload.
  assert.deepEqual(T.steps({ ...p, exercises: ["bird-dog"], rounds: 1 }), [
    { exercise: "bird-dog", phase: "main", round: 1, side: "", seconds: 0 },
  ]);
});

test("advanced catalog additions do not enter beginner or intermediate automatic plans", () => {
  for (const level of ["Beginner", "Intermediate"])
    for (const focus of ["legs", "upper", "back", "core"])
      for (const equipment of ["None", "Chair", "Bar", "Bars", "Park"])
        for (let week = 0; week < 4; week++) {
          const p = T.focusPlan(
            C.adapt({ level, minutes: 25, equipment }),
            focus,
            level,
            equipment,
            week,
          );
          assert.ok(p.exercises.every((id) => E[id].level !== "Advanced"));
          assert.ok(
            p.exercises.every((id) => T.required(E[id].equipment, equipment)),
          );
        }
});

test("catalog searches Movement additions, filters equipment and shows pictures before and during a session", async () => {
  const b = await boot();
  await b.route("movement");
  const doc = b.w.document;
  assert.equal(doc.querySelectorAll("[data-exercise-card]").length, 117);
  for (const card of doc.querySelectorAll("[data-exercise-card]"))
    assert.ok(card.querySelector("figure svg"));
  assert.ok(doc.querySelector(".grid > .card .exerciseillustration"));
  let input = doc.querySelector("#catalog-search");
  input.value = "тяга резинки";
  input.dispatchEvent(new b.w.Event("input", { bubbles: true }));
  await settle();
  assert.equal(doc.querySelectorAll("[data-exercise-card]").length, 1);
  assert.equal(
    doc.querySelector("[data-exercise-card]").dataset.exerciseCard,
    "movement-row",
  );
  assert.equal(doc.activeElement.id, "catalog-search");
  await b.click('[data-action="catalog-reset"]');
  const equipment = doc.querySelector("#catalog-equipment");
  equipment.value = "Pool";
  equipment.dispatchEvent(new b.w.Event("change", { bubbles: true }));
  await settle();
  assert.equal(doc.querySelectorAll("[data-exercise-card]").length, 5);
  assert.ok(
    [...doc.querySelectorAll("[data-exercise-card]")].every(
      (card) => E[card.dataset.exerciseCard].equipment === "Pool",
    ),
  );
  await b.click('[data-action="catalog-reset"]');
  await b.click(
    '[data-action="exercise-session"][data-exercise="movement-hip"]',
  );
  assert.ok(doc.querySelector("#modal figure svg"));
  await b.submit({});
  assert.equal(b.state().draft.plan.exercises[0], "movement-hip");
  assert.ok(doc.querySelector(".workout .exerciseillustration svg"));
  assert.equal(doc.querySelector("#step-countdown").textContent, "20 с");
  assert.equal(b.state().draft.stepLeft, 20000);
  assert.deepEqual(b.errors, []);
  b.dom.window.close();
});
