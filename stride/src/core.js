/* Shared, dependency-free domain model. Used by browser and Worker. */
(function (root) {
  "use strict";
  const MAX_BYTES = 850000;
  const dateKey = (d = new Date()) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  function validDate(s) {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(s + "T12:00:00Z");
    return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === s;
  }
  const addDays = (s, n) => {
    const d = new Date(s + "T12:00:00");
    d.setDate(d.getDate() + n);
    return dateKey(d);
  };
  const scheduled = (n) =>
    ({ 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 6] })[n] || [1, 3, 5];
  const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
  const uid = () =>
    globalThis.crypto?.randomUUID?.() ||
    `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  function fail(label) {
    throw new Error("Некорректное поле: " + label);
  }
  function obj(v, label) {
    if (!v || typeof v !== "object" || Array.isArray(v)) fail(label);
    return v;
  }
  function text(v, label, max = 1000, def = "") {
    if (v === undefined) return def;
    if (typeof v !== "string" || v.length > max) fail(label);
    return v;
  }
  function num(v, label, min, max, def, integer = false) {
    if (v === undefined && def !== undefined) return def;
    if (
      typeof v !== "number" ||
      !Number.isFinite(v) ||
      v < min ||
      v > max ||
      (integer && !Number.isInteger(v))
    )
      fail(label);
    return v;
  }
  function choice(v, values, label, def) {
    if (v === undefined) return def;
    if (!values.includes(v)) fail(label);
    return v;
  }
  function bool(v, label, def = false) {
    if (v === undefined) return def;
    if (typeof v !== "boolean") fail(label);
    return v;
  }
  function day(v, label) {
    if (!validDate(v)) fail(label);
    return v;
  }
  function array(v, label, max = 10000) {
    if (!Array.isArray(v) || v.length > max) fail(label);
    return v;
  }
  function safeURL(v) {
    const s = text(v, "url", 2000);
    if (s && !/^https?:\/\//i.test(s)) fail("url");
    if (s) {
      try {
        const u = new URL(s);
        if (!["http:", "https:"].includes(u.protocol)) fail("url");
      } catch {
        fail("url");
      }
    }
    return s;
  }
  function defaults() {
    return {
      version: 3,
      checks: {},
      logs: [],
      library: [],
      sessions: [],
      events: [],
      shopping: {},
      level: "Beginner",
      diet: "Balanced",
      days: "3",
      preferences: {
        minutes: 15,
        energy: 3,
        energyDate: "",
        place: "Home",
        goal: "Consistency",
        reminder: "18:00",
        reminderOn: false,
        weekdays: [1, 3, 5],
        foodMethod: "Any",
        equipment: "None",
        exclusions: [],
      },
      portions: 1,
      mealSwaps: {},
      daySettings: {},
      mealDays: 1,
      onboarded: false,
      draft: null,
      routines: [],
      schedule: [],
      metrics: [],
      program: "flexible",
      programStart: "",
      lastReminder: "",
    };
  }
  function validate(input) {
    const s = obj(input, "journal");
    if (s.version !== undefined && ![1, 2, 3].includes(s.version))
      fail("version");
    const d = defaults();
    d.checks = {};
    for (const [k, v] of Object.entries(obj(s.checks, "checks"))) {
      if (!/^\d{4}-\d{2}-\d{2}-[012]$/.test(k) || !validDate(k.slice(0, 10)))
        fail("checks.date");
      d.checks[k] = bool(v, "checks");
    }
    if (Object.keys(d.checks).length > 30000) fail("checks.length");
    const dates = new Set();
    d.logs = array(s.logs, "logs").map((l) => {
      obj(l, "log");
      const date = day(l.date, "log.date");
      if (dates.has(date)) fail("duplicate log");
      dates.add(date);
      return {
        date,
        energy: num(l.energy, "energy", 1, 5, undefined, true),
        sleep: num(l.sleep, "sleep", 0, 24),
        mood: choice(
          l.mood,
          ["Great", "Good", "Okay", "Low", "Difficult"],
          "mood",
          "Okay",
        ),
        notes: text(l.notes, "notes", 5000),
      };
    });
    d.library = array(s.library, "library", 1000).map((r, i) => {
      obj(r, "resource");
      return {
        id: text(r.id, "resource.id", 100, `legacy-resource-${i}`),
        title: text(r.title, "title", 120),
        category: choice(
          r.category,
          ["Movement", "Nutrition", "Mindset", "Sleep", "Other"],
          "category",
          "Other",
        ),
        url: safeURL(r.url),
        notes: text(r.notes, "notes", 5000),
      };
    });
    const libraryIds = d.library.map((r) => r.id);
    if (new Set(libraryIds).size !== libraryIds.length)
      fail("duplicate resource");
    const ids = new Set();
    d.sessions = array(s.sessions ?? [], "sessions", 10000).map((r, i) => {
      obj(r, "session");
      const id = text(r.id, "session.id", 100, `legacy-session-${i}`);
      if (ids.has(id)) fail("duplicate session");
      ids.add(id);
      const item = {
        id,
        date: day(r.date, "session.date"),
        kind: choice(r.kind, ["movement", "mindfulness"], "kind", "movement"),
        minutes: num(r.minutes, "minutes", 0.1, 240),
        effort: choice(
          r.effort,
          ["Comfortable", "Challenging", "Too difficult"],
          "effort",
          "Comfortable",
        ),
        fit: num(r.fit, "fit", 1, 5, 3, true),
        plannedMinutes: num(r.plannedMinutes, "plannedMinutes", 1, 240, 15),
        notes: text(r.notes, "session.notes", 2000),
      };
      if (r.details !== undefined)
        item.details = array(r.details, "details", 100).map((x) => ({
          exercise: text(x.exercise, "exercise", 100),
          round: num(x.round, "round", 1, 10, 1, true),
          side: choice(x.side, ["", "Левая", "Правая"], "side", ""),
          phase: choice(
            x.phase,
            ["warmup", "main", "cooldown"],
            "phase",
            "main",
          ),
          step: num(x.step, "step", 0, 299, 0, true),
        }));
      if (r.plan !== undefined) item.plan = validatePlan(r.plan);
      return item;
    });
    d.events = array(s.events ?? [], "events", 1000).map((e) => {
      obj(e, "event");
      return {
        name: choice(
          e.name,
          [
            "workout_started",
            "workout_completed",
            "checkin_saved",
            "plan_adjusted",
            "onboarding_completed",
            "session_resumed",
            "practice_completed",
            "mindfulness_started",
            "mindfulness_completed",
          ],
          "event.name",
          "plan_adjusted",
        ),
        date: day(e.date, "event.date"),
        at: text(e.at, "event.at", 50),
        ...(e.plannedMinutes !== undefined
          ? { plannedMinutes: num(e.plannedMinutes, "event.minutes", 1, 240) }
          : {}),
      };
    });
    d.level = choice(
      s.level,
      ["Beginner", "Intermediate"],
      "level",
      "Beginner",
    );
    d.diet = choice(
      s.diet,
      ["Balanced", "Vegetarian", "Plant-based"],
      "diet",
      "Balanced",
    );
    d.days = choice(s.days, ["2", "3", "4"], "days", "3");
    const p = obj(s.preferences ?? {}, "preferences");
    d.preferences = {
      minutes: num(p.minutes, "preferences.minutes", 5, 60, 15, true),
      energy: num(p.energy, "preferences.energy", 1, 5, 3, true),
      energyDate: p.energyDate ? day(p.energyDate, "energyDate") : "",
      place: choice(p.place, ["Home", "Outdoors", "Gym"], "place", "Home"),
      goal: choice(
        p.goal,
        ["Consistency", "Strength", "More energy", "Recovery"],
        "goal",
        "Consistency",
      ),
      foodMethod: choice(
        p.foodMethod,
        ["Any", "NoCook", "Quick", "Cook"],
        "foodMethod",
        "Any",
      ),
      equipment: choice(
        p.equipment,
        ["None", "Chair", "Mat", "Bar", "Bars", "Park"],
        "equipment",
        "None",
      ),
      reminder: text(p.reminder, "reminder", 5, "18:00"),
      reminderOn: bool(p.reminderOn, "reminderOn"),
      weekdays: array(p.weekdays ?? scheduled(d.days), "weekdays", 7).map((n) =>
        num(n, "weekday", 0, 6, undefined, true),
      ),
      exclusions: array(p.exclusions ?? [], "exclusions", 20).map((x) =>
        text(x, "exclusion", 80),
      ),
    };
    if (
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.preferences.reminder) ||
      new Set(d.preferences.weekdays).size !== d.preferences.weekdays.length
    )
      fail("preferences");
    d.portions = num(s.portions, "portions", 1, 12, 1, true);
    d.mealDays = num(s.mealDays, "mealDays", 1, 7, 1, true);
    for (const k of ["shopping", "mealSwaps"]) {
      d[k] = {};
      for (const [key, v] of Object.entries(obj(s[k] ?? {}, k))) {
        if (key.length > 150 || Object.keys(d[k]).length >= 500) fail(k);
        if (k === "shopping") d[k][key] = bool(v, k);
        else
          d[k][key] =
            typeof v === "boolean" ? Number(v) : num(v, k, 0, 1000, 0, true);
      }
    }
    d.daySettings = {};
    for (const [key, v] of Object.entries(
      obj(s.daySettings ?? {}, "daySettings"),
    )) {
      day(key, "daySettings.date");
      obj(v, "daySettings");
      d.daySettings[key] = {
        mode: choice(
          v.mode,
          ["movement", "rest", "skipped"],
          "mode",
          "movement",
        ),
        minutes: num(v.minutes, "day.minutes", 5, 60, 15, true),
      };
    }
    if (Object.keys(d.daySettings).length > 1000) fail("daySettings");
    d.onboarded = bool(s.onboarded, "onboarded", s.version !== 3);
    d.lastReminder = text(s.lastReminder, "lastReminder", 10);
    d.routines = array(s.routines ?? [], "routines", 100).map((x) => ({
      id: text(x.id, "routine.id", 100),
      name: text(x.name, "routine.name", 100),
      plan: validatePlan(x.plan),
    }));
    d.schedule = array(s.schedule ?? [], "schedule", 1000).map((x) => ({
      id: text(x.id, "scheduled.id", 100),
      date: day(x.date, "scheduled.date"),
      routineId: text(x.routineId, "routineId", 100),
    }));
    d.metrics = array(s.metrics ?? [], "metrics", 2000).map((x) => ({
      id: text(x.id, "metric.id", 100),
      date: day(x.date, "metric.date"),
      name: text(x.name, "metric.name", 100),
      unit: text(x.unit, "metric.unit", 30),
      value: num(x.value, "metric.value", 0, 1000000),
      note: text(x.note, "metric.note", 1000),
    }));
    d.program = choice(
      s.program,
      ["flexible", "balanced", "strength", "split"],
      "program",
      "flexible",
    );
    d.programStart = s.programStart ? day(s.programStart, "programStart") : "";
    if (s.draft) {
      const w = obj(s.draft, "draft");
      d.draft = {
        id: text(w.id, "draft.id", 100),
        kind: choice(
          w.kind,
          ["movement", "mindfulness"],
          "draft.kind",
          "movement",
        ),
        date: day(w.date, "draft.date"),
        index: num(w.index, "draft.index", 0, 99, 0, true),
        elapsed: num(w.elapsed, "draft.elapsed", 0, 86400000, 0),
        rest: num(w.rest, "draft.rest", 0, 60000, 0),
        paused: bool(w.paused, "draft.paused", true),
        plan: validatePlan(w.plan),
        details: array(w.details ?? [], "draft.details", 100).map((x) => ({
          exercise: text(x.exercise, "exercise", 100),
          round: num(x.round, "round", 1, 10, 1, true),
          side: choice(x.side, ["", "Левая", "Правая"], "side", ""),
          phase: choice(
            x.phase,
            ["warmup", "main", "cooldown"],
            "phase",
            "main",
          ),
          step: num(x.step, "step", 0, 299, 0, true),
        })),
        swaps: {},
        stepLeft: num(w.stepLeft, "stepLeft", 0, 3600000, 0),
        skipped: array(w.skipped ?? [], "skipped", 300).map((v) =>
          num(v, "skipped.index", 0, 299, 0, true),
        ),
      };
      for (const [k, v] of Object.entries(obj(w.swaps ?? {}, "draft.swaps"))) {
        if (!/^\d{1,2}$/.test(k)) fail("swap key");
        d.draft.swaps[k] = bool(v, "draft.swap");
      }
    }
    if (
      d.draft &&
      (d.draft.plan.exercises.length === 0 ||
        d.draft.index >= root.StrideTraining.steps(d.draft.plan).length)
    )
      fail("draft.index");
    if (new TextEncoder().encode(JSON.stringify(d)).length > MAX_BYTES)
      throw new Error(
        "Журнал превышает 850 КБ. Экспортируйте и сократите историю.",
      );
    return d;
  }
  function validatePlan(p) {
    obj(p, "plan");
    if (
      p.exercises !== undefined &&
      (!Array.isArray(p.exercises) || p.exercises.length === 0)
    )
      fail("plan.exercises");
    return {
      structured: bool(p.structured, "structured"),
      focus: choice(
        p.focus,
        ["full", "legs", "upper", "back", "core"],
        "focus",
        "full",
      ),
      restSeconds: num(p.restSeconds, "restSeconds", 0, 180, 30, true),
      roundRest: num(p.roundRest, "roundRest", 0, 300, 60, true),
      duration: num(p.duration, "duration", 1, 60, 15, true),
      rounds: num(p.rounds, "rounds", 1, 5, 1, true),
      mode: choice(
        p.mode,
        ["Recovery", "Quick", "Full", "Rest"],
        "mode",
        "Full",
      ),
      place: choice(p.place, ["Home", "Outdoors", "Gym"], "plan.place", "Home"),
      exercises: array(
        p.exercises ?? ["squat", "wall", "march"],
        "plan.exercises",
        8,
      ).map((x) =>
        choice(x, Object.keys(root.StrideExercises), "exercise", "march"),
      ),
      reason: text(p.reason, "plan.reason", 500),
    };
  }
  function adapt({
    minutes = 15,
    energy = 3,
    place = "Home",
    level = "Beginner",
    goal = "Consistency",
    equipment = "None",
    lastEffort,
  } = {}) {
    const recovery =
      energy <= 2 || goal === "Recovery" || lastEffort === "Too difficult";
    const duration = recovery ? Math.min(minutes, 10) : minutes;
    const mode = recovery ? "Recovery" : duration <= 10 ? "Quick" : "Full";
    let exercises =
      level === "Intermediate"
        ? ["air-squat", "pushup", "reverse-lunge", "bridge", "prone-w", "plank"]
        : ["air-squat", "pushup-knee", "bridge", "bird-dog", "prone-w"];
    if (equipment === "Chair") exercises[0] = "squat";
    if (place === "Outdoors")
      exercises =
        level === "Intermediate"
          ? ["air-squat", "pushup", "reverse-lunge", "calf", "prone-w"]
          : ["air-squat", "wall", "walk", "calf"];
    if (level === "Intermediate" && ["Bar", "Park"].includes(equipment))
      exercises[4] = "pullup";
    if (level === "Intermediate" && ["Bars", "Park"].includes(equipment))
      exercises[1] = "dip";
    if (recovery) exercises = ["walk", "reach"];
    else if (duration <= 10) exercises = exercises.slice(0, 2);
    else if (duration <= 15) exercises = exercises.slice(0, 3);
    const rounds =
      recovery || duration <= 10
        ? 1
        : duration <= 15
          ? 2
          : duration <= 25
            ? level === "Intermediate" && goal === "Strength"
              ? 3
              : 2
            : 3;
    return {
      duration,
      mode,
      rounds,
      place,
      exercises,
      reason: recovery
        ? "Облегчённый вариант по вашему самочувствию, цели или последней оценке нагрузки."
        : `${duration} минут · ${exercises.length} движения · ${rounds} круга. ${place === "Outdoors" ? "Движения для улицы." : equipment === "Mat" ? "Можно использовать коврик." : "Упражнения с собственным весом."}`,
    };
  }
  function dayPlan(s, date = dateKey()) {
    const weekday = (new Date(date + "T12:00:00").getDay() + 6) % 7;
    const override = s.daySettings[date];
    const isTraining = override
      ? override.mode === "movement"
      : s.preferences.weekdays.includes(weekday);
    const check = s.logs.find((l) => l.date === date);
    const energy =
      check?.energy ??
      (s.preferences.energyDate === date ? s.preferences.energy : 3);
    const recent = s.sessions
      .filter((l) => l.kind === "movement" && l.date < date)
      .sort((a, b) => a.date.localeCompare(b.date))
      .at(-1);
    const lastEffort =
      recent && recent.date >= addDays(date, -14) ? recent.effort : undefined;
    let p = adapt({
      ...s.preferences,
      minutes: override?.minutes ?? s.preferences.minutes,
      energy,
      level: s.level,
      lastEffort,
    });
    if (s.program !== "flexible") {
      const dayIndex = Math.max(
        0,
        Math.floor(
          (new Date(date + "T12:00:00") -
            new Date((s.programStart || date) + "T12:00:00")) /
            86400000,
        ),
      );
      const week = Math.floor(dayIndex / 7) % 4;
      const focus =
        s.program === "split"
          ? ["legs", "upper", "full"][
              Math.max(0, s.preferences.weekdays.indexOf(weekday)) % 3
            ]
          : "full";
      p = root.StrideTraining.focusPlan(
        p,
        focus,
        s.level,
        s.preferences.equipment,
        week,
      );
      if (week === 0 || week === 3) p.rounds = Math.max(1, p.rounds - 1);
      p.reason +=
        " Неделя " +
        (week + 1) +
        " · " +
        (week === 0
          ? "знакомство"
          : week === 3
            ? "облегчение"
            : "рабочий ритм");
    }
    return {
      ...p,
      mode:
        override?.mode === "skipped" ? "Rest" : isTraining ? p.mode : "Rest",
      reason: isTraining
        ? p.reason
        : override?.mode === "skipped"
          ? "Вы решили пропустить этот день. Пропущенные занятия не накапливаются."
          : "День восстановления. При желании выберите прогулку или перенесите занятие.",
      date,
    };
  }
  function summary(s, now = new Date()) {
    const end = typeof now === "string" ? now : dateKey(now),
      from = addDays(end, -6);
    const logs = s.logs.filter((l) => l.date >= from && l.date <= end);
    const sessions = (s.sessions || []).filter(
      (l) => l.date >= from && l.date <= end,
    );
    const movement = sessions.filter((l) => l.kind === "movement");
    return {
      logs: logs.length,
      energy: logs.length
        ? (logs.reduce((n, l) => n + l.energy, 0) / logs.length).toFixed(1)
        : null,
      minutes: sessions.reduce((n, l) => n + l.minutes, 0),
      workouts: movement.length,
      short: movement.filter((l) => l.minutes <= 10).length,
      fit: movement.length
        ? (
            movement.reduce((n, l) => n + (l.fit || 3), 0) / movement.length
          ).toFixed(1)
        : null,
      activeDays: new Set(sessions.map((l) => l.date)).size,
    };
  }
  // Calendar arithmetic uses UTC here so DST never changes the number of days.
  const dayStamp = (date) => Date.parse(date + "T12:00:00Z");
  const metricKey = (m) => JSON.stringify([m.name, m.unit]);
  function progressRange(s, filter = {}, today = dateKey()) {
    const period = String(filter.period ?? "30");
    if (period === "custom") {
      if (
        !validDate(filter.start) ||
        !validDate(filter.end) ||
        filter.start > filter.end ||
        filter.end > today
      )
        throw Error(
          "Проверьте период: начало не позже окончания, окончание не позже сегодня.",
        );
      return { start: filter.start, end: filter.end };
    }
    if (period === "0") {
      const dates = [...s.logs, ...s.sessions, ...s.metrics]
        .map((r) => r.date)
        .filter((d) => d <= today)
        .sort();
      return { start: dates[0] || today, end: today };
    }
    const days = [7, 30, 90, 365].includes(Number(period))
      ? Number(period)
      : 30;
    return { start: addDays(today, 1 - days), end: today };
  }
  function progressSummary(s, range, filter = {}) {
    const { start, end } = range;
    if (!validDate(start) || !validDate(end) || start > end)
      throw Error("Некорректный период аналитики.");
    const inside = (r) => r.date >= start && r.date <= end;
    const sessions = s.sessions.filter(
      (r) => inside(r) && (!filter.kind || r.kind === filter.kind),
    );
    const logs = s.logs.filter(inside);
    const metrics = s.metrics.filter(
      (r) => inside(r) && (!filter.metric || metricKey(r) === filter.metric),
    );
    const groups = new Map();
    for (const m of metrics) {
      const key = metricKey(m);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    }
    const calendarDays =
      Math.round((dayStamp(end) - dayStamp(start)) / 86400000) + 1;
    const activeDates = new Set(sessions.map((r) => r.date));
    const firstWeekday = (new Date(start + "T12:00:00Z").getUTCDay() + 6) % 7;
    const byWeekday = weekdays.map((label, i) => {
      const offset = (i - firstWeekday + 7) % 7;
      return {
        label,
        days: Math.max(0, Math.floor((calendarDays - 1 - offset) / 7) + 1),
        active: 0,
      };
    });
    for (const date of activeDates)
      byWeekday[(new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7].active++;
    const mean = (key) =>
      logs.length ? logs.reduce((n, r) => n + r[key], 0) / logs.length : null;
    return {
      sessions,
      logs,
      metrics,
      calendarDays,
      activeDays: activeDates.size,
      movementMinutes: sessions
        .filter((r) => r.kind === "movement")
        .reduce((n, r) => n + r.minutes, 0),
      pauseMinutes: sessions
        .filter((r) => r.kind === "mindfulness")
        .reduce((n, r) => n + r.minutes, 0),
      energy: mean("energy"),
      sleep: mean("sleep"),
      weekdays: byWeekday,
      groups: [...groups].map(([key, entries]) => {
        const rows = entries
          .slice()
          .sort((a, b) => a.date.localeCompare(b.date));
        const values = rows.map((r) => r.value);
        return {
          key,
          name: rows[0].name,
          unit: rows[0].unit,
          rows,
          average: values.reduce((n, v) => n + v, 0) / values.length,
          min: Math.min(...values),
          max: Math.max(...values),
          change: rows.at(-1).value - rows[0].value,
        };
      }),
    };
  }
  function energyBuckets(logs, { start, end }) {
    const days = Math.round((dayStamp(end) - dayStamp(start)) / 86400000) + 1;
    const size = Math.max(1, Math.ceil(days / 14));
    return Array.from({ length: Math.ceil(days / size) }, (_, i) => {
      const from = addDays(start, i * size),
        to = addDays(start, Math.min(days - 1, (i + 1) * size - 1));
      const rows = logs.filter((r) => r.date >= from && r.date <= to);
      return {
        start: from,
        end: to,
        count: rows.length,
        value: rows.length
          ? rows.reduce((n, r) => n + r.energy, 0) / rows.length
          : null,
      };
    });
  }
  function metricsCSV(rows) {
    const cell = (value) => {
      let text = String(value ?? "");
      // Spreadsheet formula prefixes are text, including after leading whitespace.
      if (/^[\s\uFEFF]*[=+@-]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    return (
      "\uFEFF" +
      [
        ["Дата", "Показатель", "Значение", "Единица", "Заметка"],
        ...rows
          .slice()
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((m) => [m.date, m.name, m.value, m.unit, m.note]),
      ]
        .map((row) => row.map(cell).join(";"))
        .join("\r\n")
    );
  }
  root.StrideCore = {
    MAX_BYTES,
    dateKey,
    validDate,
    addDays,
    scheduled,
    weekdays,
    uid,
    defaults,
    validate,
    adapt,
    dayPlan,
    summary,
    metricKey,
    progressRange,
    progressSummary,
    energyBuckets,
    metricsCSV,
  };
})(globalThis);
