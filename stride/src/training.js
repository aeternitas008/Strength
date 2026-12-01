/* Adapted concepts from Movement; no dependency on its mutable global state. */
(function (root) {
  const E = () => root.StrideExercises;
  function prescription(id) {
    const e = E()[id];
    const side =
      e.sides || /на сторону/.test(e.reps) ? ["Левая", "Правая"] : [""];
    const seconds =
      e.seconds ??
      (/секунд/.test(e.reps)
        ? Number(e.reps.match(/\d+/)?.[0] || 20)
        : /минут/.test(e.reps)
          ? 60
          : 0);
    return { side, seconds, label: e.reps };
  }
  function steps(plan) {
    if (!plan.structured)
      return Array.from({ length: plan.rounds }, (_, r) =>
        plan.exercises.flatMap((id) =>
          (E()[id].sides ? ["Левая", "Правая"] : [""]).map((side) => ({
            exercise: id,
            phase: "main",
            round: r + 1,
            side,
            seconds: E()[id].seconds || 0,
          })),
        ),
      ).flat();
    const out = [];
    function add(id, phase, round) {
      const p = prescription(id);
      for (const side of p.side)
        out.push({
          exercise: id,
          phase,
          round,
          side,
          seconds:
            phase === "warmup" ? 30 : phase === "cooldown" ? 30 : p.seconds,
        });
    }
    ["march", "reach"].forEach((id) => add(id, "warmup", 0));
    for (let r = 1; r <= plan.rounds; r++)
      plan.exercises.forEach((id) => add(id, "main", r));
    add("reach", "cooldown", 0);
    return out;
  }
  function required(equipment, available) {
    return (
      equipment === "None" ||
      equipment === available ||
      (available === "Park" && ["Bar", "Bars"].includes(equipment))
    );
  }
  function focusPlan(plan, focus, level, equipment, variation = 0) {
    if (focus === "full") return { ...plan, focus };
    const groups = {
      legs: ["Ноги и ягодицы", "Задняя поверхность тела"],
      upper: ["Грудь, плечи и трицепс", "Спина и бицепс"],
      back: ["Задняя поверхность тела", "Спина и бицепс"],
      core: ["Корпус"],
    };
    let ids = Object.keys(E()).filter(
      (id) =>
        groups[focus]?.includes(E()[id].group) &&
        required(E()[id].equipment, equipment) &&
        (E()[id].level === "Beginner" ||
          (level === "Intermediate" && E()[id].level === "Intermediate")),
    );
    if (!ids.length) ids = plan.exercises;
    const shift = variation % ids.length;
    ids = ids.slice(shift).concat(ids.slice(0, shift));
    return {
      ...plan,
      focus,
      exercises: ids.slice(0, Math.min(plan.exercises.length, 4)),
    };
  }
  root.StrideTraining = { steps, prescription, required, focusPlan };
})(globalThis);
