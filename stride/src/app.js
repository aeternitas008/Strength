/* Stride v3: explicit state, safe views and delegated actions. */
(() => {
  "use strict";
  const C = StrideCore,
    $ = (s) => document.querySelector(s);
  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const label = {
    Home: "Дома",
    Outdoors: "На улице",
    Gym: "В зале",
    Consistency: "Регулярность",
    Strength: "Сила",
    "More energy": "Больше энергии",
    Recovery: "Восстановление",
    Beginner: "Начинающий",
    Intermediate: "Есть опыт",
    Advanced: "Продвинутый",
    Band: "Резинка",
    Pool: "Бассейн",
    GymMachine: "Гравитрон",
    HighSupport: "Устойчивая высокая опора",
    Balanced: "Смешанное",
    Vegetarian: "Вегетарианское",
    "Plant-based": "Растительное",
    None: "Без оборудования",
    Chair: "Стул и стена",
    Mat: "Коврик и стена",
    Bar: "Турник",
    Bars: "Брусья",
    Park: "Турник и брусья",
    Comfortable: "Комфортно",
    Challenging: "Непросто",
    "Too difficult": "Слишком сложно",
    Great: "Отлично",
    Good: "Хорошо",
    Okay: "Нормально",
    Low: "Мало сил",
    Difficult: "Трудный день",
    Movement: "Движение",
    Nutrition: "Питание",
    Mindset: "Внимание к себе",
    Sleep: "Сон",
    Other: "Другое",
  };
  const pages = {
    today: "Сегодня",
    plan: "Мой план",
    movement: "Движение",
    nutrition: "Питание",
    mindfulness: "Пауза",
    progress: "Прогресс",
    library: "Библиотека",
    settings: "Настройки",
  };
  const buttons = (a, text, cls = "button", extra = "") =>
    `<button type="button" class="${cls}" data-action="${a}" ${extra}>${esc(text)}</button>`;
  const sectionIcon = (name) =>
    `<svg class="section-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#section-${name}"></use></svg>`;
  const input = (name, title, type = "text", value = "", extra = "") =>
    `<label for="f-${name}">${esc(title)}</label><input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${extra}>`;
  const select = (name, title, values, value) =>
    `<label for="f-${name}">${esc(title)}</label><select name="${name}" id="f-${name}">${values.map((v) => `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(label[v] || v)}</option>`).join("")}</select>`;
  const intro = (title, sub, action = "") =>
    `<div class="intro"><div><h1>${esc(title)}</h1><p>${esc(sub)}</p></div>${action}</div>`;
  const nice = (date) =>
    new Date(date + "T12:00:00").toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "short",
    });
  const weekday = (date) =>
    C.weekdays[(new Date(date + "T12:00:00").getDay() + 6) % 7];
  let identity = null,
    envelope = null,
    sync = null,
    page = "today",
    locked = true,
    storageOK = true,
    formHandler = null,
    modalAction = null,
    undo = null,
    viewDate = C.dateKey(),
    libraryQuery = "",
    lastTick = Date.now(),
    tickCount = 0,
    authChecking = false;
  const state = () => envelope.state;
  const accountKey = (id) => "stride-v3:" + id;
  let tabId;
  try {
    tabId = sessionStorage.getItem("stride-tab") || C.uid();
    sessionStorage.setItem("stride-tab", tabId);
  } catch {
    tabId = C.uid();
  }
  const disk = new StrideStore(localStorage, tabId);
  function toast(text) {
    $("#toast").textContent = text;
    $("#toast").classList.add("visible");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(
      () => $("#toast").classList.remove("visible"),
      4500,
    );
  }
  function persist() {
    try {
      disk.write(identity.userId, envelope);
      storageOK = true;
      if (globalThis.StrideVault)
        StrideVault.save(identity.userId, envelope).catch(() =>
          toast("Офлайн-копия не обновлена. Экспортируйте журнал."),
        );
      return true;
    } catch {
      storageOK = false;
      toast(
        "Не удалось сохранить на устройстве. Экспортируйте журнал, пока вкладка открыта.",
      );
      status();
      return false;
    }
  }
  function backup(reason) {
    const b = {
      at: new Date().toISOString(),
      reason,
      state: JSON.parse(JSON.stringify(state())),
    };
    envelope.backups = [b, ...(envelope.backups || [])].slice(0, 3);
    while (
      envelope.backups.length > 1 &&
      new TextEncoder().encode(JSON.stringify(envelope)).length > 2000000
    )
      envelope.backups.pop();
    persist();
  }
  function commit(fn) {
    if (locked) return false;
    const next = JSON.parse(JSON.stringify(state()));
    try {
      fn(next);
      envelope.state = C.validate(next);
      envelope.generation++;
      envelope.dirty = true;
      persist();
      sync.changed();
      return true;
    } catch (e) {
      toast(e.message);
      return false;
    }
  }
  function event(s, name, detail = {}) {
    s.events.push({
      name,
      date: C.dateKey(),
      at: new Date().toISOString(),
      ...detail,
    });
    s.events = s.events.slice(-500);
  }
  function status() {
    const names = {
      local: "Сохранено на устройстве",
      loading: "Проверяем облако…",
      pending: "Есть изменения для отправки",
      saving: "Сохраняем в облако…",
      synced: "Синхронизировано",
      conflict: "Конфликт версий · откройте настройки",
      offline: "Нет связи · изменения на устройстве",
      auth: "Нужно войти заново",
      invalid: "Облако отклонило данные · экспортируйте копию",
    };
    $("#syncstate").textContent = !storageOK
      ? "Не сохранено на устройстве"
      : names[sync?.status] || "Проверяем аккаунт…";
    $("#syncstate").dataset.status = sync?.status || "loading";
  }
  async function api(method = "GET", data, owner = identity.userId) {
    const response = await fetch("/api/journal", {
      method,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-Stride-User": owner },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
    if (identity?.userId !== owner)
      throw Object.assign(Error("Account changed"), { status: 401 });
    if (!response.ok) {
      if (response.status === 401) {
        lock(
          "Аккаунт изменился или сессия завершена. Войдите, чтобы продолжить.",
        );
      }
      throw Object.assign(Error("API request failed"), {
        status: response.status,
      });
    }
    const r = await response.json();
    if (r.state) r.state = C.validate(r.state);
    return r;
  }
  function lock(message) {
    locked = true;
    if (sync) sync.stopped = true;
    $("#content").innerHTML =
      intro("Ваш журнал защищён", message) +
      `<section class="card"><p>До проверки аккаунта личные записи не показываются и не отправляются.</p>${buttons("reconnect", "Проверить соединение")}${buttons("offline-unlock", "Разблокировать офлайн-копию", "button outline")} <a class="button outline" href="/signin-with-chatgpt?returnTo=%2F" target="_top">Войти</a></section>`;
    if ($("#modal").open) $("#modal").close();
    $("#account").textContent = "Нужен вход";
    $("#checkin").disabled = true;
    status();
  }
  async function authenticate() {
    if (authChecking) return;
    authChecking = true;
    try {
      const r = await fetch("/api/me", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!r.ok) throw Error("auth");
      const user = await r.json();
      if (typeof user.userId !== "string") throw Error("auth");
      if (identity?.userId === user.userId && envelope) {
        locked = false;
        $("#checkin").disabled = false;
        if (sync.stopped) {
          sync.stopped = false;
          sync.ready = false;
        }
        await sync.refresh();
        render();
        return;
      }
      if (sync) sync.stopped = true;
      identity = user;
      let stored = null;
      try {
        stored = disk.read(user.userId);
      } catch {
        toast(
          "Локальная копия повреждена. Попробуем загрузить облачный журнал.",
        );
      }
      try {
        envelope = stored
          ? {
              state: C.validate(stored.state),
              revision: Number.isSafeInteger(stored.revision)
                ? stored.revision
                : 0,
              generation: stored.generation || 0,
              dirty: !!stored.dirty,
              backups: Array.isArray(stored.backups)
                ? stored.backups.slice(0, 3)
                : [],
            }
          : {
              state: C.defaults(),
              revision: 0,
              generation: 0,
              dirty: false,
              backups: [],
            };
      } catch {
        envelope = {
          state: C.defaults(),
          revision: 0,
          generation: 0,
          dirty: false,
          backups: [],
        };
        toast(
          "Локальная копия не прошла проверку. Исходный файл в браузере не изменён.",
        );
      }
      if (state().draft) {
        state().draft.paused = true;
        envelope.dirty = true;
        envelope.generation++;
        persist();
      }
      locked = false;
      const owner = user.userId;
      sync = new StrideSync({
        request: (method, data) => api(method, data, owner),
        read: () => {
          if (identity?.userId !== owner)
            throw Object.assign(Error("Account changed"), { status: 401 });
          return envelope;
        },
        write: (patch) => {
          if (identity?.userId !== owner) return;
          const replaced =
            JSON.stringify(patch.state) !== JSON.stringify(state());
          if (replaced) backup("Перед загрузкой облачной версии");
          envelope = { ...envelope, ...patch };
          if (replaced && state().draft) state().draft.paused = true;
          persist();
          if (replaced) render();
        },
        change: () => {
          status();
          if (!locked && page === "settings") render();
        },
      });
      $("#account").textContent = user.email || "Личный аккаунт";
      $("#checkin").disabled = false;
      render();
      await sync.refresh();
      render();
      if (
        !state().onboarded &&
        !state().logs.length &&
        !state().sessions.length &&
        !sync.conflict
      )
        onboarding();
    } catch {
      lock(
        "Нет связи для проверки аккаунта. Подключитесь к сети и повторите вход.",
      );
    } finally {
      authChecking = false;
    }
  }
  function modal(title, body, onSave, saveLabel = "Сохранить", actions = null) {
    $("#modalform").innerHTML =
      `<h2 id="modal-title">${esc(title)}</h2>${body}<p id="form-error" role="alert"></p><div class="actions">${buttons("close-modal", "Отмена", "button outline")}${onSave ? `<button type="submit" class="button">${esc(saveLabel)}</button>` : ""}</div>`;
    formHandler = onSave;
    modalAction = actions;
    if (!$("#modal").open) $("#modal").showModal();
  }
  function download(data = state(), name = "stride-journal") {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = name + "-" + C.dateKey() + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function stats() {
    const s = state(),
      sessions = s.sessions.filter((l) => l.date === C.dateKey()),
      log = s.logs.find((l) => l.date === C.dateKey());
    return `<section class="stats">${[
      [
        "Движение",
        sessions
          .filter((l) => l.kind === "movement")
          .reduce((n, l) => n + l.minutes, 0) + " мин",
        "Подтверждённое вами время",
      ],
      [
        "Пауза",
        sessions
          .filter((l) => l.kind === "mindfulness")
          .reduce((n, l) => n + l.minutes, 0) + " мин",
        "Завершённые практики",
      ],
      ["Энергия", log ? log.energy + " / 5" : "—", "Сегодняшний чек-ин"],
      [
        "Ритм недели",
        C.summary(s).activeDays + " дн.",
        "Дни с записанной активностью",
      ],
    ]
      .map(
        ([t, v, f]) =>
          `<div class="stat"><div class="stat-top">${t}</div><div class="stat-value">${esc(v)}</div><div class="stat-foot">${f}</div></div>`,
      )
      .join("")}</section>`;
  }
  function weekCard() {
    const w = C.summary(state());
    return `<section class="card"><span class="eyebrow">ПОСЛЕДНИЕ 7 ДНЕЙ</span><h2>Ваш ритм</h2><p>${w.workouts} занятий · ${w.minutes} минут активности · ${w.logs} чек-инов.</p><p>${w.fit ? "План подходит в среднем на " + w.fit + " / 5. " : ""}${w.short >= 2 ? "Короткие занятия помогли вам двигаться " + w.short + " раза. Можно оставить их в следующем плане." : w.workouts ? "Какой формат было легче вписать в день?" : "Первый небольшой шаг — уже начало."}</p>${buttons("preferences", "Настроить ритм", "text-btn")}<p class="muted">Это описание ваших записей. Оно не устанавливает причин между сном, настроением и активностью.</p></section>`;
  }
  function chart() {
    const s = state(),
      days = Array.from({ length: 7 }, (_, i) => C.addDays(C.dateKey(), i - 6));
    const logs = days.map((date) => s.logs.find((l) => l.date === date));
    return `<div class="chart-card"><h2>Энергия за 7 дней</h2><div class="energy-chart" role="img" aria-label="Энергия по дням. Пропуски показаны прочерком.">${days.map((date, i) => `<div class="energy-column"><div class="energy-track">${logs[i] ? `<div class="energy-fill energy-${logs[i].energy}">${logs[i].energy}</div>` : "<span>—</span>"}</div><small>${nice(date)}</small></div>`).join("")}</div><details><summary>Значения в таблице</summary><table><thead><tr><th>Дата</th><th>Энергия / 5</th></tr></thead><tbody>${days.map((d, i) => `<tr><td>${nice(d)}</td><td>${logs[i]?.energy ?? "Нет записи"}</td></tr>`).join("")}</tbody></table></details></div>`;
  }
  function todayView() {
    const s = state(),
      p = C.dayPlan(s),
      completed = s.sessions.some(
        (l) => l.date === p.date && l.kind === "movement",
      ),
      latest = s.sessions
        .filter((l) => l.kind === "movement")
        .sort((a, b) => a.date.localeCompare(b.date))
        .at(-1),
      returning = latest && latest.date < C.addDays(p.date, -3);
    return (
      intro(
        "В своём ритме. Каждый день.",
        "Посильное движение, забота о себе и место для жизни.",
        buttons("day-settings", "Изменить сегодня", "button outline"),
      ) +
      `<section class="hero"><div><span class="eyebrow">${returning ? "РАДЫ ВАШЕМУ ВОЗВРАЩЕНИЮ" : "ПЛАН НА СЕГОДНЯ"}</span><h2>${s.draft ? "Продолжим с того же места?" : completed ? "Вы уже сделали шаг для себя." : p.mode === "Rest" ? "Сегодня можно восстановиться." : p.mode === "Recovery" ? "Пусть сегодня будет легче." : "Небольшой шаг — ваш выбор."}</h2><p>${esc(p.reason)}</p>${buttons(s.draft ? "resume" : completed ? "history" : p.mode === "Rest" ? "day-settings" : "start", s.draft ? "Продолжить" : completed ? "Посмотреть результат" : p.mode === "Rest" ? "Выбрать активность" : `Начать · до ${p.duration} мин`)} ${returning ? buttons("quick", "Начать с 8 минут", "text-btn") : ""}</div><div class="hero-art" aria-hidden="true"><div class="plant">🌿</div></div></section>${stats()}<div class="columns"><section class="card"><h2>Три способа позаботиться о себе</h2><div class="activity"><span class="activity-icon">${sectionIcon("movement")}</span><div><h3>${p.mode === "Rest" ? "Восстановление" : "Движение · до " + p.duration + " мин"}</h3><p>${completed ? "Активность записана" : esc(p.mode === "Rest" ? "Прогулка по желанию" : p.rounds + " круга · " + label[p.place])}</p></div><a class="text-btn" href="#movement">Открыть</a></div><div class="activity"><span class="activity-icon peach">${sectionIcon("nutrition")}</span><div><h3>Питание в удобном формате</h3><p>${s.checks[p.date + "-1"] ? "Намерение отмечено" : "Выберите блюда и соберите список"}</p></div><a class="text-btn" href="#nutrition">Открыть</a></div><div class="activity"><span class="activity-icon lavender">${sectionIcon("mindfulness")}</span><div><h3>Пауза на 1, 3 или 5 минут</h3><p>Можно просто спокойно посидеть</p></div><a class="text-btn" href="#mindfulness">Открыть</a></div></section>${weekCard()}</div><div class="bottom-grid">${chart()}<section class="card"><h2>Как вы сегодня?</h2><p>Короткий чек-ин помогает подобрать нагрузку на этот день. Вчерашняя энергия не переносится автоматически.</p>${buttons("checkin", "Отметить состояние")}</section></div>${legacyBanner()}`
    );
  }
  function legacyBanner() {
    let legacy = false;
    try {
      legacy = !!localStorage.getItem("stride-v1");
    } catch {}
    return legacy
      ? `<section class="card"><h2>У вас есть журнал предыдущей версии</h2><p>Он не привязан к аккаунту. Перенесите его вручную, только если это ваши записи.</p>${buttons("legacy-import", "Просмотреть перенос", "text-btn")}</section>`
      : "";
  }
  let planMonth = C.dateKey().slice(0, 7);
  function agenda(date) {
    return state()
      .schedule.filter((x) => x.date === date)
      .map((x) => {
        const r = state().routines.find((r) => r.id === x.routineId);
        return r
          ? `<div class="day-row"><span>${esc(r.name)}</span>${buttons("routine-start", "Начать", "text-btn", `data-id="${esc(r.id)}"`)}${buttons("unschedule", "Убрать", "text-btn", `data-id="${esc(x.id)}"`)}</div>`
          : "";
      })
      .join("");
  }
  function monthCalendar() {
    const first = planMonth + "-01",
      d = new Date(first + "T12:00:00"),
      days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(),
      offset = (d.getDay() + 6) % 7;
    return `<section class="card"><h2>Календарь месяца</h2><label for="plan-month">Месяц</label><input id="plan-month" type="month" value="${planMonth}"><div class="month-grid">${C.weekdays.map((x) => `<b>${x}</b>`).join("")}${Array.from({ length: offset }, () => "<span></span>").join("")}${Array.from(
      { length: days },
      (_, i) => {
        const date = planMonth + "-" + String(i + 1).padStart(2, "0"),
          done = state().sessions.some((x) => x.date === date),
          scheduled = state().schedule.filter((x) => x.date === date).length;
        return buttons(
          "calendar-date",
          i + 1 + (done ? " ✓" : "") + (scheduled ? " · " + scheduled : ""),
          "button outline",
          `data-date="${date}" aria-label="${date}${scheduled ? " · занятий: " + scheduled : ""}"`,
        );
      },
    ).join(
      "",
    )}</div><h3>${nice(viewDate)}</h3>${agenda(viewDate) || "<p>Нет дополнительных комплексов.</p>"}${buttons("edit-day", "Изменить основной план", "text-btn", `data-date="${viewDate}"`)}${buttons("routine-editor", "Создать комплекс", "text-btn")}</section>`;
  }
  function planView() {
    const today = C.dateKey(),
      monday = C.addDays(
        today,
        -((new Date(today + "T12:00:00").getDay() + 6) % 7),
      );
    return (
      intro(
        "План, в котором есть место жизни.",
        "Переносите занятия и выбирайте посильный объём.",
        buttons("preferences", "Мой ритм") +
          buttons("program", "Выбрать программу", "button outline"),
      ) +
      monthCalendar() +
      Array.from({ length: 14 }, (_, i) => {
        const date = C.addDays(monday, i),
          p = C.dayPlan(state(), date),
          done = state().sessions.some(
            (l) => l.date === date && l.kind === "movement",
          );
        return `<div class="day-row"><div><h3>${weekday(date)} · ${nice(date)}${date === today ? " · сегодня" : ""}</h3><p>${done ? "✓ Выполнено" : p.mode === "Rest" ? "Восстановление" : `${p.duration} мин · ${p.rounds} круга · ${label[p.place]}`}</p></div>${buttons("edit-day", "Изменить", "text-btn", `data-date="${date}"`)}</div>${agenda(date)}`;
      }).join("")
    );
  }
  const exercise = StrideExercises;
  let exerciseGroup = "Все",
    exerciseLevel = "Все",
    exerciseEquipment = "Все",
    exerciseQuery = "",
    exerciseCategory = "Все";
  const exerciseCategories = () => [
    ...new Set(
      Object.values(exercise).map((e) =>
        e.category === "Все тренировки"
          ? "Разминка"
          : e.category || "Силовая тренировка",
      ),
    ),
  ];
  function catalog() {
    const query = exerciseQuery
      .trim()
      .toLocaleLowerCase("ru-RU")
      .replace(/ё/g, "е");
    const items = Object.entries(exercise).filter(
      ([id, e]) =>
        (exerciseGroup === "Все" || e.group === exerciseGroup) &&
        (exerciseLevel === "Все" || e.level === exerciseLevel) &&
        (exerciseEquipment === "Все" || e.equipment === exerciseEquipment) &&
        (exerciseCategory === "Все" ||
          (e.category === "Все тренировки"
            ? "Разминка"
            : e.category || "Силовая тренировка") === exerciseCategory) &&
        (!query ||
          `${e.name} ${e.cue} ${e.group} ${e.category || ""} ${label[e.equipment]}`
            .toLocaleLowerCase("ru-RU")
            .replace(/ё/g, "е")
            .includes(query)),
    );
    const options = (values, selected) =>
      values
        .map(
          (value) =>
            `<option value="${esc(value)}" ${value === selected ? "selected" : ""}>${esc(label[value] || value)}</option>`,
        )
        .join("");
    return `<section class="card" id="exercise-catalog"><h2>Каталог упражнений · ${Object.keys(exercise).length}</h2><p>Силовые упражнения, резинка, йога, растяжка, бег и бассейн. На каждой карточке — схема двух положений и подсказки к движению.</p><label for="catalog-search">Найти упражнение<input id="catalog-search" type="search" value="${esc(exerciseQuery)}" placeholder="Например: резинка, кошка, плавание…" autocomplete="off"></label><div class="catalog-filters"><label for="catalog-category">Направление<select id="catalog-category">${options(["Все", ...exerciseCategories()], exerciseCategory)}</select></label><label for="catalog-group">Группа<select id="catalog-group">${options(["Все", ...new Set(Object.values(exercise).map((e) => e.group))], exerciseGroup)}</select></label><label for="catalog-level">Уровень<select id="catalog-level">${options(["Все", "Beginner", "Intermediate", "Advanced"], exerciseLevel)}</select></label><label for="catalog-equipment">Оборудование<select id="catalog-equipment">${options(["Все", ...new Set(Object.values(exercise).map((e) => e.equipment))], exerciseEquipment)}</select></label></div><div class="catalog-result"><p id="catalog-count" role="status">Найдено: ${items.length} из ${Object.keys(exercise).length}</p>${buttons("catalog-reset", "Сбросить фильтры", "text-btn")}</div><p class="muted">Начните с комфортного количества повторений. Сложные варианты выбирайте после освоения базовых. Для резинки, турника и бассейна нужно соответствующее оборудование и место.</p></section><div class="grid exercise-catalog-grid">${items.map(([id, e]) => `<article class="card exercise-card" data-exercise-card="${id}"><span class="eyebrow">${esc(e.group)}</span><h3>${esc(e.name)}</h3><p>${label[e.level]} · ${label[e.equipment]}</p>${StrideIllustration(id, true)}<p><b>${esc(e.reps)}</b></p><details><summary>Как выполнять</summary><p>${esc(e.cue)}</p></details>${buttons("exercise-session", "Выбрать для отдельного занятия", "button outline", `data-exercise="${id}"`)}</article>`).join("") || '<section class="card"><p>Нет упражнений с такими фильтрами. Измените запрос или сбросьте фильтры.</p></section>'}</div>`;
  }
  const phaseNames = {
    warmup: "Разминка",
    main: "Основная часть",
    cooldown: "Завершение",
  };
  const focusNames = {
    full: "Всё тело",
    legs: "Ноги",
    upper: "Верх тела",
    back: "Спина",
    core: "Корпус",
  };
  function stepOf(w) {
    const q = StrideTraining.steps(w.plan);
    return { ...q[w.index], total: q.length };
  }
  function routineCards() {
    return `<section class="card"><h2>Мои комплексы</h2>${buttons("routine-editor", "Создать комплекс")}${
      state()
        .routines.map(
          (r) =>
            `<div class="day-row"><div><h3>${esc(r.name)}</h3><p>${focusNames[r.plan.focus]} · ${r.plan.exercises.length} упражнений · ${r.plan.rounds} круга</p></div><div>${buttons("routine-start", "Начать", "button", `data-id="${esc(r.id)}"`)}${buttons("routine-schedule", "В календарь", "text-btn", `data-id="${esc(r.id)}"`)}${buttons("routine-editor", "Изменить", "text-btn", `data-id="${esc(r.id)}"`)}</div></div>`,
        )
        .join("") ||
      "<p>Соберите комплекс из каталога и повторяйте его в удобные дни.</p>"
    }</section>`;
  }
  function movementView() {
    const s = state(),
      w = s.draft;
    if (w?.kind === "movement") {
      const st = stepOf(w),
        total = st.total,
        round = st.round,
        id = w.swaps[w.index] ? exercise[st.exercise].swap : st.exercise,
        e = exercise[id];
      return (
        intro(
          "Одно движение за другим.",
          "Пауза и отдых не добавляются к активному времени.",
        ) +
        `<section class="card workout"><span class="eyebrow">${phaseNames[st.phase]} · ${st.side ? st.side + " сторона · " : ""}${round ? "Круг " + round + " · " : ""}ШАГ ${w.index + 1} / ${total}</span><h2>${e.name}</h2><p>${e.cue}</p>${StrideIllustration(id)}<p><b>${e.reps}</b></p>${st.seconds ? `<h2 id="step-countdown">${Math.ceil((w.stepLeft ?? st.seconds * 1000) / 1000)} с</h2><p>После таймера подтвердите шаг вручную.</p>` : ""}<div class="session-clock" id="session-clock">${Math.floor(w.elapsed / 60000)}:${String(Math.floor(w.elapsed / 1000) % 60).padStart(2, "0")}</div><p id="rest-label" role="status">${w.paused ? "На паузе" : w.rest ? "Отдых · " + Math.ceil(w.rest / 1000) + " с" : "Выполняйте в своём темпе"}</p><div class="actions">${buttons(w.paused ? "resume" : "pause", w.paused ? "Продолжить" : "Пауза")}${buttons("next", w.index + 1 === total ? "Завершить" : "Готово · следующий", "button outline", w.rest || w.paused ? "disabled" : "")}${w.rest ? buttons("skip-rest", "Пропустить отдых", "text-btn") : ""}${buttons("swap-exercise", "Заменить движение", "text-btn")}${buttons("skip-step", "Пропустить шаг", "text-btn")}</div><div class="actions">${buttons("finish", "Закончить раньше", "text-btn")}${buttons("discard", "Отменить занятие", "text-btn")}</div><p class="muted">Прекратите движение, которое вызывает боль. Длительность — ориентир, а фактическое время вы подтвердите в конце.</p></section>`
      );
    }
    const p = C.dayPlan(s);
    return (
      intro(
        "Двигайтесь с вниманием к себе.",
        p.reason,
        buttons(
          w ? "resume" : "start",
          w
            ? "Продолжить практику"
            : p.mode === "Rest"
              ? "Выбрать занятие"
              : "Начать занятие",
        ),
      ) +
      `<section class="card"><h2>${p.mode === "Rest" ? "День восстановления" : `До ${p.duration} минут · ${p.rounds} круга`}</h2><p>${label[p.place]} · ${label[s.preferences.equipment]}. Это ориентир, а не жёсткий таймер. Сложность можно изменить.</p>${buttons("day-settings", "Изменить сегодня", "text-btn")}</section><div class="grid">${p.exercises
        .map((id) => {
          const e = exercise[id];
          return `<article class="card"><h3>${e.name}</h3>${StrideIllustration(id, true)}<p>${e.reps}</p><p>${e.cue}</p></article>`;
        })
        .join("")}</div>` +
      routineCards() +
      catalog()
    );
  }
  function mindfulnessView() {
    const w = state().draft;
    if (w?.kind === "mindfulness")
      return (
        intro(
          "Пауза для себя.",
          "Дышите комфортно или просто посидите спокойно.",
        ) +
        `<section class="card centered"><div class="breath ${w.paused ? "" : "running"}" aria-hidden="true">${sectionIcon("mindfulness")}</div><h2 id="mind-time">${Math.max(0, Math.ceil((w.plan.duration * 60000 - w.elapsed) / 1000))} с</h2><p>${w.paused ? "Практика на паузе." : "Не нужно подстраиваться под круг. Выберите свой ритм."}</p>${buttons(w.paused ? "resume" : "pause", w.paused ? "Продолжить" : "Пауза")} ${buttons("discard", "Отменить", "text-btn")}</section>`
      );
    return (
      intro(
        "Немного пространства для себя.",
        "Без спешки и обязательных результатов.",
      ) +
      `<section class="card centered"><div class="breath" aria-hidden="true">${sectionIcon("mindfulness")}</div><h2>Сколько времени подарите себе?</h2><div class="actions centered-actions">${[1, 3, 5].map((n) => buttons("start-mind", n + " мин", "button", `data-minutes="${n}"`)).join("")}</div><p>В скрытой вкладке практика приостанавливается. Завершённое время появится в истории.</p></section>`
    );
  }
  const recipes = StrideRecipes;
  const methods = {
    Any: "Любая обработка",
    NoCook: "Без готовки",
    Quick: "Короткая готовка · до 15 мин",
    Cook: "Обычная готовка",
  };
  function mealOptions(slot) {
    return recipes.filter(
      (r) =>
        r.slot === slot &&
        (state().preferences.foodMethod === "Any" ||
          r.method === state().preferences.foodMethod) &&
        r.diets.includes(state().diet) &&
        !r.allergens.some((a) => state().preferences.exclusions.includes(a)),
    );
  }
  function meals() {
    return [0, 1, 2].map((i) => {
      const opts = mealOptions(i);
      return opts[(state().mealSwaps[i] || 0) % opts.length];
    });
  }
  function shopping() {
    const chosen = meals(),
      s = state(),
      items = {};
    chosen.filter(Boolean).forEach((r) =>
      r.items.forEach(([name, q, unit]) => {
        items[name] ||= { q: 0, unit };
        items[name].q += q * s.portions * s.mealDays;
      }),
    );
    const signature =
      chosen.map((r) => r?.id || "none").join(".") +
      "." +
      s.portions +
      "." +
      s.mealDays;
    return { items, signature };
  }
  function nutritionView() {
    const s = state(),
      { items, signature } = shopping();
    return (
      intro(
        "От идеи блюда к вашему столу.",
        "Простые рецепты и список продуктов.",
        buttons("food-settings", "Предпочтения и готовка"),
      ) +
      `<div class="card"><p>Рецептов в каталоге: ${recipes.length}. Фильтр: ${methods[s.preferences.foodMethod]}.</p><p>${s.portions} порц. на блюдо · повторить меню на ${s.mealDays} дн.</p><p>Ингредиенты-исключения: ${esc(s.preferences.exclusions.join(", ") || "не выбраны")}. Проверяйте упаковку и состав продуктов. Количества — ориентир под ваш аппетит.</p></div><div class="grid">${meals()
        .map((r, i) =>
          r
            ? `<article class="card"><span class="eyebrow">${["ЗАВТРАК", "ОБЕД", "УЖИН"][i]} · ${r.prep} МИН АКТИВНО · ${methods[r.method]}</span><h3>${r.name}</h3><p>${r.items.map(([n, q, u]) => `${n} ${q * s.portions} ${u}`).join(", ")}</p><details><summary>Как приготовить</summary><p>${r.steps}</p>${r.wait ? `<p>Дополнительно: ${r.wait === 480 ? "ночь в холодильнике" : "ожидание " + r.wait + " мин"}. Полное время около ${r.time} мин.</p>` : ""}<p>Содержит: ${r.allergens.join(", ") || "проверьте состав выбранных продуктов"}</p></details>${buttons("swap-meal", "Другой вариант", "text-btn", `data-slot="${i}" ${mealOptions(i).length < 2 ? "disabled" : ""}`)}</article>`
            : '<article class="card"><h3>Нет подходящего варианта</h3><p>Измените предпочтения или выберите собственное блюдо.</p></article>',
        )
        .join(
          "",
        )}</div><section class="card"><h2>Без готовки — не значит сырые бобовые</h2><p>В холодных блюдах используйте уже приготовленные бобовые и консервы. Молочные продукты — из пастеризованного молока; яйца, мясо и рыбу готовьте полностью. Овощи и фрукты промывайте под проточной водой. Скоропортящиеся готовые блюда храните в холодильнике.</p><p>Разнообразие овощей, бобовых, цельнозерновых продуктов и источников белка важнее отсутствия нагрева. <a href="https://www.who.int/news-room/fact-sheets/detail/healthy-diet" target="_blank" rel="noopener noreferrer">О разнообразном рационе · ВОЗ</a> · <a href="https://www.fda.gov/food/buy-store-serve-safe-food/selecting-and-serving-produce-safely" target="_blank" rel="noopener noreferrer">Безопасная подготовка продуктов · FDA</a></p></section><section class="card"><h2>Список покупок</h2><p>Для выбранного меню на ${s.mealDays} дн. Отметьте купленное или уже имеющееся дома. При изменении меню, порций или числа дней создаётся отдельный список.</p>${Object.entries(
        items,
      )
        .map(([n, v]) => {
          const key = signature + ":" + n;
          return `<label class="shopping-item"><input type="checkbox" data-shop="${esc(key)}" ${s.shopping[key] ? "checked" : ""}>${n}<span>${v.q} ${v.unit}</span></label>`;
        })
        .join(
          "",
        )}<div class="actions">${buttons("copy-shopping", "Скопировать", "button outline")}${buttons("nourishment", s.checks[C.dateKey() + "-1"] ? "✓ Забота о питании отмечена" : "Отметить заботу о питании")}</div></section>`
    );
  }
  const progressFilters = new Map();
  function progressFilter() {
    const user = identity.userId;
    if (!progressFilters.has(user)) {
      let saved;
      try {
        saved = JSON.parse(localStorage.getItem("stride-progress:" + user));
      } catch {}
      const filter = {
        period: ["7", "30", "90", "365", "0", "custom"].includes(
          String(saved?.period),
        )
          ? String(saved.period)
          : "30",
        start: saved?.start,
        end: saved?.end,
        metric: typeof saved?.metric === "string" ? saved.metric : "",
        kind: ["movement", "mindfulness"].includes(saved?.kind)
          ? saved.kind
          : "",
      };
      try {
        C.progressRange(state(), filter);
      } catch {
        filter.period = "30";
      }
      progressFilters.set(user, filter);
    }
    const filter = progressFilters.get(user);
    if (
      filter.metric &&
      !state().metrics.some((m) => C.metricKey(m) === filter.metric)
    )
      filter.metric = "";
    return filter;
  }
  function saveProgressFilter(update, focus) {
    const next = { ...progressFilter(), ...update };
    C.progressRange(state(), next);
    progressFilters.set(identity.userId, next);
    try {
      localStorage.setItem(
        "stride-progress:" + identity.userId,
        JSON.stringify(next),
      );
    } catch {
      toast("Фильтр применён. Не удалось сохранить его на устройстве.");
    }
    render();
    if (focus) document.getElementById(focus)?.focus();
  }
  const decimal = (n) =>
    n === null ? "—" : Number(n.toFixed(2)).toLocaleString("ru-RU");
  function progressReport() {
    const filter = progressFilter(),
      range = C.progressRange(state(), filter);
    return { filter, range, ...C.progressSummary(state(), range, filter) };
  }
  function progressControls(report) {
    const { filter, range } = report;
    const groups = [
      ...new Map(state().metrics.map((m) => [C.metricKey(m), m])).entries(),
    ];
    return `<section class="card progress-controls" aria-label="Фильтры аналитики"><h2>Период и показатели</h2><div class="progress-fields"><label for="history-period">Период<select id="history-period">${[
      ["7", "7 дней"],
      ["30", "30 дней"],
      ["90", "90 дней"],
      ["365", "365 дней"],
      ["0", "Вся история"],
      ["custom", "Свои даты"],
    ]
      .map(
        ([value, name]) =>
          `<option value="${value}" ${filter.period === value ? "selected" : ""}>${name}</option>`,
      )
      .join(
        "",
      )}</select></label><label for="progress-kind">Активность<select id="progress-kind">${[
      ["", "Движение и паузы"],
      ["movement", "Движение"],
      ["mindfulness", "Паузы"],
    ]
      .map(
        ([value, name]) =>
          `<option value="${value}" ${filter.kind === value ? "selected" : ""}>${name}</option>`,
      )
      .join(
        "",
      )}</select></label><label for="progress-metric">Показатель<select id="progress-metric"><option value="">Все показатели</option>${groups.map(([key, m]) => `<option value="${esc(key)}" ${filter.metric === key ? "selected" : ""}>${esc(m.name)} · ${esc(m.unit)}</option>`).join("")}</select></label></div>${filter.period === "custom" ? `<div class="progress-fields"><label for="progress-start">С<input id="progress-start" type="date" max="${C.dateKey()}" value="${range.start}"></label><label for="progress-end">По<input id="progress-end" type="date" max="${C.dateKey()}" value="${range.end}"></label></div>${buttons("progress-apply", "Применить даты", "button outline")}<p id="progress-error" role="alert"></p>` : ""}<p>${nice(range.start)} ${range.start.slice(0, 4)} — ${nice(range.end)} ${range.end.slice(0, 4)} · ${report.calendarDays} календ. дн.</p><small>Период действует на аналитику, показатели и список активности. Фильтр активности меняет занятия и дни недели; чек-ины учитываются независимо. Фильтры сохраняются на этом устройстве отдельно для каждого аккаунта.</small></section>`;
  }
  function progressOverview(report) {
    const stats = [
      ["Дни активности", report.activeDays + " из " + report.calendarDays],
      ["Движение", decimal(report.movementMinutes) + " мин"],
      ["Паузы", decimal(report.pauseMinutes) + " мин"],
      [
        "Средняя энергия",
        report.energy === null ? "—" : decimal(report.energy) + " / 5",
      ],
      [
        "Средний сон",
        report.sleep === null ? "—" : decimal(report.sleep) + " ч",
      ],
      ["Чек-ины", report.logs.length],
    ];
    return `<section class="card"><h2>За выбранный период</h2><dl class="progress-summary">${stats.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join("")}</dl><p class="muted">Дни активности — разные даты с записанным занятием или паузой, по выбранному фильтру. Средние считаются по ${report.logs.length} чек-инам; пропуски исключаются, записанный ноль учитывается.</p></section>`;
  }
  function periodEnergy(report) {
    const buckets = C.energyBuckets(report.logs, report.range);
    return `<section class="card"><h2>Энергия за период</h2><p>Среднее по записям в каждом интервале. Прочерк означает отсутствие записей.</p><div class="period-energy" role="img" aria-label="График средней энергии. Точные значения в таблице ниже.">${buckets.map((b) => `<div class="period-energy-column"><div class="period-energy-track">${b.value === null ? "<span>—</span>" : `<svg class="period-energy-bar" viewBox="0 0 48 130" preserveAspectRatio="none" aria-hidden="true"><rect x="0" y="${130 - b.value * 26}" width="48" height="${b.value * 26}" fill="#b7cba3"/></svg><span>${decimal(b.value)}</span>`}</div><small>${nice(b.start)}</small></div>`).join("")}</div><details><summary>Значения энергии по интервалам</summary><div class="progress-table"><table><thead><tr><th>Интервал</th><th>Энергия / 5</th><th>Чек-ины</th></tr></thead><tbody>${buckets.map((b) => `<tr><td>${b.start}${b.start !== b.end ? " — " + b.end : ""}</td><td>${decimal(b.value)}</td><td>${b.count}</td></tr>`).join("")}</tbody></table></div></details></section>`;
  }
  function weekdayPanel(report) {
    return `<section class="card"><h2>В какие дни было удобнее</h2><p>Дни с активностью / число таких дней недели в периоде. Несколько занятий за день считаются одним активным днём. Это описание записей, а не оценка пропусков.</p><div class="weekday-activity">${report.weekdays.map((d) => `<div><b>${d.label}</b><progress max="${d.days || 1}" value="${d.active}" aria-label="${d.label}: ${d.active} из ${d.days}"></progress><span>${d.active} / ${d.days}</span></div>`).join("")}</div></section>`;
  }
  function metricsPanel(report) {
    return `<section class="card"><h2>Показатели и достижения</h2><div class="actions">${buttons("metric-edit", "Добавить показатель")}${buttons("metrics-csv", "Скачать CSV за период", "button outline", report.metrics.length ? "" : "disabled")}</div><p>Каждый показатель и единица имеют отдельный график. Изменение — последнее значение минус первое; оно само по себе не означает улучшение. CSV содержит выбранные показатели; полный журнал сохраняется в настройках.</p>${
      report.groups
        .map((group) => {
          const { rows, name, unit, min, max } = group;
          const dates = rows.map((m) => Date.parse(m.date + "T12:00:00Z")),
            lo = dates[0],
            hi = dates.at(-1);
          const x = (i) =>
            lo === hi ? 250 : 25 + ((dates[i] - lo) / (hi - lo)) * 450;
          const y = (v) =>
            min === max ? 80 : 135 - ((v - min) / (max - min)) * 110;
          return `<article class="metric-group"><h3>${esc(name)} · ${esc(unit)}</h3><div class="metric-summary"><b>Последнее: ${decimal(rows.at(-1).value)} ${esc(unit)}</b><span>Изменение: ${group.change > 0 ? "+" : ""}${decimal(group.change)} ${esc(unit)}</span><span>Среднее: ${decimal(group.average)} · мин: ${decimal(min)} · макс: ${decimal(max)}</span><small>${rows.length} записей · ${new Set(rows.map((m) => m.date)).size} дн. с записями</small></div><svg class="metric-chart" viewBox="0 0 500 165" role="img" aria-label="${esc(name)} (${esc(unit)}): график по датам"><title>${esc(name)}: ${rows.length} записей. Значения доступны в таблице.</title>${rows.length > 1 ? `<polyline points="${rows.map((m, i) => `${x(i)},${y(m.value)}`).join(" ")}" fill="none" stroke="#35634c" stroke-width="3"/>` : ""}${rows.map((m, i) => `<circle cx="${x(i)}" cy="${y(m.value)}" r="4" fill="#35634c"><title>${m.date}: ${m.value} ${esc(unit)}</title></circle>`).join("")}<text x="25" y="160">${rows[0].date}</text><text x="475" y="160" text-anchor="end">${rows.at(-1).date}</text></svg>${buttons("metric-repeat", "Записать на сегодня", "button outline", `data-id="${esc(rows.at(-1).id)}"`)}<details open><summary>Записи и редактирование</summary><div class="progress-table"><table><thead><tr><th>Дата</th><th>Результат</th><th>Действия</th></tr></thead><tbody>${rows
            .slice()
            .reverse()
            .map(
              (m) =>
                `<tr><td>${m.date}</td><td>${decimal(m.value)} ${esc(m.unit)}<small class="metric-note">${esc(m.note)}</small></td><td>${buttons("metric-edit", "Изменить", "text-btn", `data-id="${esc(m.id)}"`)}${buttons("metric-delete", "Удалить", "text-btn", `data-id="${esc(m.id)}"`)}</td></tr>`,
            )
            .join("")}</tbody></table></div></details></article>`;
        })
        .join("") ||
      "<p>За этот период показателей нет. Добавьте запись или выберите другой период.</p>"
    }</section>`;
  }
  function metricEditor(id, repeat = false) {
    const source =
      state().metrics.find((x) => x.id === id) ||
      (!id
        ? state()
            .metrics.filter((x) => C.metricKey(x) === progressFilter().metric)
            .at(-1)
        : null);
    const m =
      repeat || !id
        ? source
          ? { name: source.name, unit: source.unit }
          : null
        : source;
    if (repeat) id = undefined;
    modal(
      "Запись прогресса",
      input(
        "name",
        "Показатель",
        "text",
        m?.name || "",
        'maxlength="100" required',
      ) +
        input(
          "date",
          "Дата",
          "date",
          m?.date || C.dateKey(),
          'required max="' + C.dateKey() + '"',
        ) +
        input(
          "value",
          "Результат",
          "number",
          m?.value ?? "",
          'min="0" max="1000000" step="any" required',
        ) +
        input(
          "unit",
          "Единица · повторы, сек, км",
          "text",
          m?.unit || "",
          'maxlength="30" required',
        ) +
        input("note", "Заметка", "text", m?.note || "", 'maxlength="1000"'),
      (f) => {
        const name = f.get("name").trim(),
          unit = f.get("unit").trim();
        if (
          !name ||
          !unit ||
          !C.validDate(f.get("date")) ||
          f.get("date") > C.dateKey() ||
          f.get("value").trim() === ""
        )
          throw Error(
            "Укажите название, единицу, результат и дату не позже сегодня.",
          );
        const saved = commit((s) => {
          s.metrics = s.metrics.filter((m) => m.id !== id);
          s.metrics.push({
            id: id || C.uid(),
            date: f.get("date"),
            name,
            value: Number(f.get("value")),
            unit,
            note: f.get("note").trim(),
          });
        });
        if (!saved) return false;
        const range = C.progressRange(state(), progressFilter());
        return f.get("date") < range.start || f.get("date") > range.end
          ? "Сохранено. Запись вне выбранного периода аналитики."
          : true;
      },
    );
  }
  function historyView() {
    const s = state(),
      report = progressReport(),
      end = C.dateKey();
    const sessions = report.sessions
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date));
    const log = s.logs.find((l) => l.date === viewDate);
    // The day editor is independent of analytics filters, so historical records remain editable.
    const daySessions = s.sessions.filter((l) => l.date === viewDate);
    return (
      intro(
        "Ваша история, которую можно исправить.",
        "Посмотрите свой ритм за период или выберите день для редактирования.",
        `<div class="actions">${buttons("metric-edit", "Добавить показатель")}${buttons("manual-session", "Добавить активность", "button outline")}</div>`,
      ) +
      progressControls(report) +
      progressOverview(report) +
      periodEnergy(report) +
      weekdayPanel(report) +
      metricsPanel(report) +
      `<section class="card"><h2>Записи за день</h2><p>Выбор дня для редактирования не зависит от фильтров аналитики.</p><label for="history-date">Дата</label><input id="history-date" type="date" max="${end}" value="${viewDate}"><h3>${nice(viewDate)}</h3>${log ? `<p>Энергия ${log.energy}/5 · ${label[log.mood]} · сон ${log.sleep} ч.</p><p class="user-notes">${esc(log.notes)}</p>` : "<p>Чек-ина пока нет.</p>"}${buttons("checkin", "Изменить чек-ин", "button outline", `data-date="${viewDate}"`)}${log ? buttons("delete-log", "Удалить чек-ин", "text-btn", `data-date="${viewDate}"`) : ""}${daySessions.map(sessionRow).join("")}</section><section class="card"><h2>Активность за выбранный период</h2><p>${sessions.length} записей · ${decimal(report.movementMinutes + report.pauseMinutes)} мин</p>${sessions.length ? sessions.map(sessionRow).join("") : "<p>Нет записей за этот период.</p>"}</section>`
    );
  }
  function sessionRow(r) {
    return `<div class="day-row"><div><h3>${nice(r.date)} · ${r.kind === "movement" ? "Движение" : "Пауза"} · ${r.minutes} мин</h3><p>${label[r.effort]} · план подошёл на ${r.fit}/5</p>${r.details?.length ? `<details><summary>Выполненные шаги: ${r.details.length}</summary><p>${r.details.map((d) => esc(exercise[d.exercise]?.name || d.exercise) + " · круг " + d.round).join("<br>")}</p></details>` : ""}</div><div>${buttons("edit-session", "Изменить", "text-btn", `data-id="${esc(r.id)}"`)}${buttons("delete-session", "Удалить", "text-btn", `data-id="${esc(r.id)}"`)}</div></div>`;
  }
  function libraryView() {
    const items = state().library.filter((r) =>
      (r.title + " " + r.notes + " " + r.category)
        .toLowerCase()
        .includes(libraryQuery.toLowerCase()),
    );
    return (
      intro(
        "Сохраните то, что помогает.",
        "Ссылки, заметки и полезные идеи.",
        buttons("add-resource", "Добавить"),
      ) +
      `<label for="library-search">Поиск по библиотеке</label><input type="search" id="library-search" value="${esc(libraryQuery)}" placeholder="Название, тема или заметка"><div class="grid">${items.map((r) => `<article class="card"><span class="eyebrow">${label[r.category]}</span><h3>${esc(r.title)}</h3><p class="user-notes">${esc(r.notes)}</p>${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Открыть источник</a>` : ""}<div class="actions">${buttons("edit-resource", "Изменить", "text-btn", `data-id="${esc(r.id)}"`)}${buttons("delete-resource", "Удалить", "text-btn", `data-id="${esc(r.id)}"`)}</div></article>`).join("") || '<div class="empty">Пока ничего не найдено.</div>'}</div><section class="card"><h2>Нужна подсказка к занятию?</h2><p>Краткие инструкции и варианты замены находятся в разделе движения.</p><a href="#movement">Открыть движения</a></section>`
    );
  }
  function settingsView() {
    const s = state();
    return (
      intro(
        "Ваш ритм и ваши данные.",
        "Все настройки доступны и на телефоне.",
      ) +
      `<section class="card"><h2>Аккаунт</h2><p>${esc(identity.email || identity.userId)}</p><p>Часовой пояс устройства: ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}. Даты записей сохраняются как выбранные календарные дни.</p><a href="/signout-with-chatgpt?returnTo=%2F" target="_top">Выйти</a></section><section class="card"><h2>Сохранение</h2><p>${esc($("#syncstate").textContent)}</p><p>Размер журнала: ${Math.ceil(new TextEncoder().encode(JSON.stringify(s)).length / 1024)} / ${Math.floor(C.MAX_BYTES / 1024)} КБ.</p>${sync.conflict ? buttons("conflict", "Разрешить конфликт") : buttons("sync-now", "Синхронизировать", "button outline")} ${buttons("export", "Экспорт журнала", "text-btn")}${buttons("import", "Восстановить из файла", "text-btn")}${buttons("export-cloud-raw", "Скачать исходный журнал из облака", "text-btn")}<input type="file" id="import-file" accept="application/json,.json" hidden><p class="muted">Локальные копии хранятся отдельно для каждого аккаунта. После перезапуска без сети нужен вход для проверки владельца.</p></section><section class="card"><h2>Незавершённые изменения других вкладок</h2><p>Каждая вкладка хранит свою очередь отдельно. Копии с неподтверждёнными изменениями можно экспортировать.</p>${
        disk
          .copies(identity.userId)
          .map((r, i) =>
            buttons(
              "export-replica",
              "Экспорт копии " + (i + 1),
              "text-btn",
              `data-index="${i}"`,
            ),
          )
          .join("") || "<p>Других очередей нет.</p>"
      }</section><section class="card"><h2>Резервные копии</h2><p>До трёх локальных снимков перед заменой журнала. Они не заменяют внешний экспорт.</p>${(envelope.backups || []).map((b, i) => `<div class="day-row"><span>${esc(new Date(b.at).toLocaleString("ru-RU"))}<small>${esc(b.reason)}</small></span>${buttons("export-backup", "Экспорт", "text-btn", `data-index="${i}"`)}</div>`).join("") || "<p>Снимков пока нет.</p>"}</section><section class="card"><h2>Веб-приложение и офлайн</h2><p>Можно добавить Stride на главный экран через меню браузера. Офлайн-режим доступен после первой загрузки и подготовки зашифрованной копии. После запуска без сети потребуется ваша парольная фраза.</p>${buttons("offline-enable", "Подготовить офлайн-копию", "button outline")}</section><section class="card"><h2>Предпочтения</h2>${buttons("preferences", "План и дни", "button outline")} ${buttons("food-settings", "Питание", "button outline")} ${buttons("reminders", "Напоминания", "button outline")}</section>${legacyBanner()}<section class="card"><h2>Что можно улучшить?</h2><p>Сформируйте сообщение о проблеме и скопируйте его, чтобы передать команде своим способом. Личные записи в него не включаются; отправка не происходит автоматически.</p>${buttons("feedback", "Подготовить сообщение", "text-btn")}</section><section class="card"><h2>Как хранятся ваши данные</h2><p>Чек-ины, занятия, заметки и настройки сохраняются в вашем журнале на устройстве и в облаке сервиса. Записи не отправляются во внешнюю аналитику. Они остаются до удаления вами. Локальные снимки — до трёх версий; скачанные файлы управляются отдельно.</p><p>При выходе записи скрываются, но локальные копии этого аккаунта сохраняются. На общем устройстве очистите данные после экспорта, если больше не планируете им пользоваться.</p></section><section class="card danger-zone"><h2>Удалить мои записи</h2><p>Очистит журнал этого аккаунта в облаке и на устройстве, включая локальные снимки. Скачанные файлы останутся у вас.</p>${buttons("delete-data", "Удалить записи", "button outline")}</section>`
    );
  }
  function render() {
    if (locked || !envelope) return;
    page = location.hash.slice(1);
    if (!pages[page]) page = "today";
    document.querySelectorAll("nav a").forEach((a) => {
      const active = a.hash === "#" + page;
      a.classList.toggle("active", active);
      if (active) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    $("#crumb").textContent = pages[page];
    $("#date").textContent = new Date().toLocaleDateString("ru-RU", {
      weekday: "short",
      day: "numeric",
      month: "long",
    });
    $("#content").innerHTML = {
      today: todayView,
      plan: planView,
      movement: movementView,
      nutrition: nutritionView,
      mindfulness: mindfulnessView,
      progress: historyView,
      library: libraryView,
      settings: settingsView,
    }[page]();
    status();
  }
  function go(p) {
    if (location.hash === "#" + p) render();
    else location.hash = p;
  }
  function checkin(date = C.dateKey()) {
    const old = state().logs.find((l) => l.date === date);
    modal(
      "Как вы сегодня?",
      `${input("date", "Дата", "date", date, `max="${C.dateKey()}" required`)}${input("energy", "Энергия · от 1 до 5", "number", old?.energy ?? 3, 'min="1" max="5" required')}${select("mood", "Настроение", ["Great", "Good", "Okay", "Low", "Difficult"], old?.mood || "Okay")}${input("sleep", "Сон, часов", "number", old?.sleep ?? 7, 'min="0" max="24" step="0.5" required')}<label for="f-notes">Что хочется запомнить?</label><textarea id="f-notes" name="notes" maxlength="5000" rows="4">${esc(old?.notes || "")}</textarea>`,
      (f) => {
        const nextDate = f.get("date");
        if (nextDate > C.dateKey())
          throw Error("Выберите сегодняшний или прошедший день.");
        if (nextDate !== date && state().logs.some((l) => l.date === nextDate))
          throw Error("На эту дату уже есть запись. Откройте её в истории.");
        return commit((s) => {
          s.logs = s.logs.filter((l) => l.date !== date && l.date !== nextDate);
          s.logs.push({
            date: nextDate,
            energy: Number(f.get("energy")),
            mood: f.get("mood"),
            sleep: Number(f.get("sleep")),
            notes: f.get("notes"),
          });
          s.logs.sort((a, b) => a.date.localeCompare(b.date));
          event(s, "checkin_saved");
        });
      },
    );
  }
  function preferences(onboard = false) {
    const p = state().preferences;
    modal(
      onboard ? "Настроим ваш первый шаг" : "Ваш недельный ритм",
      `<p>Можно оставить готовый вариант и изменить его позже.</p>${select("level", "Опыт", ["Beginner", "Intermediate"], state().level).replace(">Beginner<", ">Начинаю<").replace(">Intermediate<", ">Есть опыт<")}${select("minutes", "Время на занятие", ["8", "15", "25", "40"], String(p.minutes))}${select("goal", "Главная цель", ["Consistency", "Strength", "More energy", "Recovery"], p.goal)}${select("place", "Где удобнее двигаться", ["Home", "Outdoors", "Gym"], p.place)}${select("equipment", "Доступная опора", ["None", "Chair", "Mat", "Bar", "Bars", "Park"], p.equipment)}<fieldset><legend>Дни движения</legend><div class="weekday-picker">${C.weekdays.map((d, i) => `<label><input type="checkbox" name="weekday" value="${i}" ${p.weekdays.includes(i) ? "checked" : ""}>${d}</label>`).join("")}</div></fieldset>`,
      (f) => {
        const days = f.getAll("weekday").map(Number);
        if (!days.length || days.length > 5)
          throw Error("Выберите от одного до пяти дней.");
        return commit((s) => {
          s.level = f.get("level");
          s.preferences = {
            ...s.preferences,
            minutes: Number(f.get("minutes")),
            goal: f.get("goal"),
            place: f.get("place"),
            equipment: f.get("equipment"),
            weekdays: days,
          };
          s.onboarded = true;
          event(s, "plan_adjusted");
        });
      },
      onboard ? "Сохранить и начать" : "Сохранить",
    );
  }
  const onboarding = () => preferences(true);
  function daySettings(date = C.dateKey()) {
    const p = C.dayPlan(state(), date);
    modal(
      "План на " + nice(date),
      `${select(
        "mode",
        "Формат",
        ["movement", "rest", "skipped"],
        p.mode === "Rest" ? "rest" : "movement",
      )
        .replace(">movement<", ">Движение<")
        .replace(">rest<", ">Восстановление<")
        .replace(
          ">skipped<",
          ">Пропустить<",
        )}${select("minutes", "Доступное время", ["8", "15", "25", "40"], String(p.duration))}${input("move", "Перенести движение на дату (необязательно)", "date", "", 'min="' + C.dateKey() + '"')}<p>Перенос заменит движение исходного дня восстановлением. История выполненной активности не изменится.</p>`,
      (f) =>
        commit((s) => {
          const target = f.get("move");
          if (target) {
            if (target === date || target < C.dateKey())
              throw Error("Выберите другую будущую дату.");
            s.daySettings[date] = {
              mode: "rest",
              minutes: Number(f.get("minutes")),
            };
            s.daySettings[target] = {
              mode: "movement",
              minutes: Number(f.get("minutes")),
            };
          } else
            s.daySettings[date] = {
              mode: f.get("mode"),
              minutes: Number(f.get("minutes")),
            };
        }),
    );
  }
  function foodSettings() {
    const s = state();
    modal(
      "Питание и список покупок",
      `${select("diet", "Предпочтение", ["Balanced", "Vegetarian", "Plant-based"], s.diet)}${select("foodMethod", "Способ приготовления", ["Any", "NoCook", "Quick", "Cook"], s.preferences.foodMethod).replace(">Any<", ">Любая обработка<").replace(">NoCook<", ">Без готовки<").replace(">Quick<", ">Короткая готовка · до 15 мин<").replace(">Cook<", ">Обычная готовка<")}${input("portions", "Порций на блюдо", "number", s.portions, 'min="1" max="12" required')}${input("mealDays", "Повторить меню на число дней", "number", s.mealDays, 'min="1" max="7" required')}<fieldset><legend>Исключить ингредиенты</legend>${["Молоко", "Соя", "Глютен", "Рыба", "Яйцо", "Орехи"].map((a) => `<label class="check-label"><input type="checkbox" name="exclusion" value="${a}" ${s.preferences.exclusions.includes(a) ? "checked" : ""}>${a}</label>`).join("")}</fieldset><p>Фильтр относится к указанному составу, а не к следам аллергенов при производстве.</p>`,
      (f) =>
        commit((s) => {
          s.diet = f.get("diet");
          s.preferences.foodMethod = f.get("foodMethod");
          s.portions = Number(f.get("portions"));
          s.mealDays = Number(f.get("mealDays"));
          s.preferences.exclusions = f.getAll("exclusion");
          s.mealSwaps = {};
        }),
    );
  }
  function start(kind = "movement", duration = 1) {
    if (state().draft) {
      modal(
        "У вас есть незавершённое занятие",
        "<p>Продолжите его или явно отмените перед началом нового.</p>" +
          buttons("resume", "Продолжить") +
          buttons("discard", "Отменить занятие", "text-btn"),
      );
      return;
    }
    const p = C.dayPlan(state());
    if (kind === "movement" && p.mode === "Rest") {
      daySettings();
      return;
    }
    const plan =
      kind === "movement"
        ? { ...p, structured: true }
        : {
            duration,
            mode: "Quick",
            rounds: 1,
            place: "Home",
            exercises: ["reach"],
            reason: "Спокойная пауза",
          };
    if (
      commit((s) => {
        s.draft = {
          id: C.uid(),
          kind,
          date: C.dateKey(),
          index: 0,
          elapsed: 0,
          rest: 0,
          paused: false,
          plan,
          details: [],
          swaps: {},
          stepLeft: StrideTraining.steps(plan)[0].seconds * 1000,
          skipped: [],
        };
        event(
          s,
          kind === "movement" ? "workout_started" : "mindfulness_started",
        );
      })
    ) {
      lastTick = Date.now();
      go(kind === "movement" ? "movement" : "mindfulness");
    }
  }
  function pause() {
    if (state().draft)
      commit((s) => {
        s.draft.paused = true;
      });
    render();
  }
  function resume() {
    if (!state().draft) return;
    commit((s) => {
      s.draft.paused = false;
    });
    lastTick = Date.now();
    if ($("#modal").open) $("#modal").close();
    go(state().draft.kind === "movement" ? "movement" : "mindfulness");
  }
  function finish() {
    const w = state().draft;
    if (!w || w.kind !== "movement") return;
    pause();
    modal(
      "Запишем результат",
      `${input("date", "Дата активности", "date", w.date, `max="${C.dateKey()}" required`)}${input("minutes", "Активные минуты · подтвердите фактическое время", "number", Math.max(1, Math.round(w.elapsed / 60000)), 'min="1" max="240" required')}${select("effort", "Как ощущалась нагрузка", ["Comfortable", "Challenging", "Too difficult"], "Comfortable")}${input("fit", "Насколько подошёл план · 1–5", "number", 3, 'min="1" max="5" required')}<p>Отдых и паузы не включены в подсказку. Сохранено шагов: ${w.details.length}.</p>`,
      (f) => {
        if (f.get("date") > C.dateKey())
          throw Error("Выберите сегодняшний или прошедший день.");
        const ok = commit((s) => {
          if (s.sessions.some((r) => r.id === w.id))
            throw Error("Эта сессия уже сохранена.");
          s.sessions.push({
            id: w.id,
            date: f.get("date"),
            kind: "movement",
            minutes: Number(f.get("minutes")),
            effort: f.get("effort"),
            fit: Number(f.get("fit")),
            plannedMinutes: w.plan.duration,
            details: w.details,
            plan: w.plan,
            notes: w.skipped?.length
              ? "Пропущено шагов: " + w.skipped.length
              : "",
          });
          s.draft = null;
          event(s, "workout_completed");
        });
        if (ok) {
          viewDate = f.get("date");
          go("progress");
        }
        return ok;
      },
      "Сохранить результат",
    );
  }
  function editSession(id) {
    const old = state().sessions.find((r) => r.id === id);
    modal(
      old ? "Исправить активность" : "Добавить активность",
      `${input("date", "Дата", "date", old?.date || viewDate, `max="${C.dateKey()}" required`)}${select(
        "kind",
        "Тип",
        ["movement", "mindfulness"],
        old?.kind || "movement",
      )
        .replace(">movement<", ">Движение<")
        .replace(
          ">mindfulness<",
          ">Спокойная пауза<",
        )}${input("minutes", "Минуты", "number", old?.minutes || 10, 'min="1" max="240" required')}${select("effort", "Нагрузка", ["Comfortable", "Challenging", "Too difficult"], old?.effort || "Comfortable")}${input("fit", "Подошло · 1–5", "number", old?.fit || 3, 'min="1" max="5" required')}`,
      (f) => {
        if (f.get("date") > C.dateKey())
          throw Error("Выберите сегодняшний или прошедший день.");
        return commit((s) => {
          const r = {
            ...old,
            id: old?.id || C.uid(),
            date: f.get("date"),
            kind: f.get("kind"),
            minutes: Number(f.get("minutes")),
            effort: f.get("effort"),
            fit: Number(f.get("fit")),
          };
          s.sessions = s.sessions.filter((l) => l.id !== r.id);
          s.sessions.push(r);
        });
      },
    );
  }
  function removeRecord(kind, id) {
    const previous = JSON.parse(JSON.stringify(state()));
    const ok = commit((s) => {
      if (kind === "log") s.logs = s.logs.filter((l) => l.date !== id);
      else if (kind === "resource")
        s.library = s.library.filter((l) => l.id !== id);
      else if (kind === "metric")
        s.metrics = s.metrics.filter((l) => l.id !== id);
      else s.sessions = s.sessions.filter((l) => l.id !== id);
    });
    if (ok) {
      undo = {
        state: previous,
        generation: envelope.generation,
        userId: identity.userId,
      };
      toast("Удалено. Можно отменить последнее удаление.");
      $("#undo").hidden = false;
      render();
    }
  }
  function resource(id) {
    const r = state().library.find((l) => l.id === id);
    modal(
      r ? "Изменить материал" : "Сохранить материал",
      `${input("title", "Название", "text", r?.title || "", 'maxlength="120" required')}${select("category", "Тема", ["Movement", "Nutrition", "Mindset", "Sleep", "Other"], r?.category || "Other")}${input("url", "Ссылка (необязательно)", "url", r?.url || "", 'maxlength="2000"')}<label for="f-notes">Заметка</label><textarea id="f-notes" name="notes" rows="4" maxlength="5000">${esc(r?.notes || "")}</textarea>`,
      (f) => {
        const title = f.get("title").trim(),
          url = f.get("url").trim();
        if (!title) throw Error("Добавьте название.");
        if (
          state().library.some(
            (l) =>
              l.id !== id &&
              ((url && l.url === url) ||
                l.title.toLowerCase() === title.toLowerCase()),
          )
        )
          throw Error("Такой материал уже есть.");
        return commit((s) => {
          s.library = s.library.filter((l) => l.id !== id);
          s.library.unshift({
            id: id || C.uid(),
            title,
            url,
            category: f.get("category"),
            notes: f.get("notes"),
          });
        });
      },
    );
  }
  function exportFile() {
    download();
  }
  function importPreview(raw, reason = "Импорт файла") {
    const imported = C.validate(raw);
    modal(
      "Проверенный журнал",
      `<p>${imported.logs.length} чек-инов · ${imported.sessions.length} занятий · ${imported.library.length} материалов.</p><p>Замена затронет текущий журнал этого аккаунта. Сначала экспортируйте его, если хотите сохранить отдельный файл. Локальный снимок также будет создан.</p>${buttons("export", "Экспортировать текущий журнал", "button outline")}`,
      () => {
        backup(reason);
        return commit((s) => {
          for (const k of Object.keys(s)) delete s[k];
          Object.assign(s, imported);
          if (s.draft) s.draft.paused = true;
        });
      },
      "Заменить журнал",
    );
  }
  async function conflict() {
    const remote = await sync.inspectConflict();
    if (!remote) return;
    const local = state(),
      cloud = remote.state || C.defaults();
    modal(
      "Выберите версию журнала",
      `<p>На устройстве: ${local.logs.length} чек-инов и ${local.sessions.length} занятий.<br>В облаке: ${cloud.logs.length} чек-инов и ${cloud.sessions.length} занятий.</p><p>Версии не объединяются автоматически. Перед выбором скачайте обе копии. Последующая запись с другого устройства снова вызовет проверку ревизии.</p><div class="actions">${buttons("export", "Экспорт устройства", "button outline")}${buttons("export-cloud", "Экспорт облака", "button outline")}</div><div class="actions">${buttons("choose-cloud", "Загрузить облачную версию")}${buttons("choose-local", "Заменить облако версией устройства", "button outline")}</div>`,
      null,
      "",
      async (action) => {
        if (action === "export-cloud") {
          download(cloud, "stride-cloud");
          return;
        }
        if (["choose-cloud", "choose-local"].includes(action)) {
          backup("Перед разрешением конфликта");
          await sync.resolve(action === "choose-cloud" ? "cloud" : "local");
          $("#modal").close();
          render();
        }
      },
    );
  }
  function advanceStep(skip) {
    const w = state().draft;
    if (!w || w.paused || w.rest) return;
    const st = stepOf(w),
      q = StrideTraining.steps(w.plan);
    if (w.details.some((d) => d.step === w.index)) {
      finish();
      return;
    }
    commit((s) => {
      const d = s.draft;
      if (skip) d.skipped.push(w.index);
      else
        d.details.push({
          exercise: w.swaps[w.index] ? exercise[st.exercise].swap : st.exercise,
          round: st.round || 1,
          step: w.index,
          side: st.side,
          phase: st.phase,
        });
      if (w.index + 1 < q.length) {
        d.index++;
        const next = q[d.index];
        d.stepLeft = next.seconds * 1000;
        d.rest =
          st.phase === "main" && next.phase === "main"
            ? (next.round !== st.round
                ? w.plan.roundRest
                : w.plan.restSeconds) * 1000
            : 0;
      } else d.paused = true;
    });
    if (w.index + 1 >= q.length) finish();
    else render();
  }
  function launchPlan(plan) {
    if (state().draft) {
      toast("Сначала завершите или отмените текущее занятие.");
      return;
    }
    if (
      commit((s) => {
        s.draft = {
          id: C.uid(),
          kind: "movement",
          date: C.dateKey(),
          index: 0,
          elapsed: 0,
          rest: 0,
          paused: false,
          plan,
          details: [],
          swaps: {},
          skipped: [],
          stepLeft: StrideTraining.steps(plan)[0].seconds * 1000,
        };
        event(s, "workout_started");
      })
    ) {
      lastTick = Date.now();
      go("movement");
    }
  }
  function routineEditor(id) {
    const old = state().routines.find((r) => r.id === id),
      p = old?.plan || { ...C.dayPlan(state()), structured: true };
    modal(
      "Сохранённый комплекс",
      `${input("name", "Название", "text", old?.name || "Мой комплекс", 'maxlength="100" required')}${select("focus", "Акцент", Object.keys(focusNames), p.focus || "full")}${input("rounds", "Круги", "number", p.rounds, 'min="1" max="5" required')}${input("restSeconds", "Отдых между упражнениями, сек", "number", p.restSeconds ?? 30, 'min="0" max="180" required')}${input("roundRest", "Отдых между кругами, сек", "number", p.roundRest ?? 60, 'min="0" max="300" required')}<label for="routine-exercises">Упражнения · выберите до 8</label><select id="routine-exercises" name="exercises" multiple size="8">${Object.entries(
        exercise,
      )
        .map(
          ([id, e]) =>
            `<option value="${id}" ${p.exercises.includes(id) ? "selected" : ""}>${e.name}</option>`,
        )
        .join(
          "",
        )}</select><p>Удерживайте Ctrl / Cmd для выбора нескольких упражнений. Порядок соответствует каталогу. Разминка и завершение добавляются отдельно.</p>`,
      (f) =>
        commit((s) => {
          const plan = {
            ...p,
            structured: true,
            focus: f.get("focus"),
            rounds: Number(f.get("rounds")),
            restSeconds: Number(f.get("restSeconds")),
            roundRest: Number(f.get("roundRest")),
            exercises: f.getAll("exercises"),
          };
          s.routines = s.routines.filter((r) => r.id !== id);
          s.routines.push({ id: id || C.uid(), name: f.get("name"), plan });
        }),
    );
  }
  const actions = {
    "offline-enable": () =>
      modal(
        "Подготовить защищённую офлайн-копию",
        input(
          "pass",
          "Парольная фраза · не менее 10 символов",
          "password",
          "",
          'minlength="10" required',
        ) +
          "<p>Сохраните фразу: восстановить её нельзя. Копия шифруется на этом устройстве. Для синхронизации позже потребуется вход в тот же аккаунт.</p>",
        async (f) => {
          await StrideVault.enable(identity.userId, envelope, f.get("pass"));
          return true;
        },
      ),
    "offline-unlock": () =>
      modal(
        "Разблокировать офлайн-журнал",
        input("pass", "Парольная фраза", "password", "", "required"),
        async (f) => {
          const copy = await StrideVault.unlock(f.get("pass"));
          const valid = C.validate(copy.envelope.state);
          identity = {
            userId: copy.owner,
            email: "Офлайн · вход для синхронизации",
          };
          envelope = { ...copy.envelope, state: valid };
          locked = false;
          sync = new StrideSync({
            request: api,
            read: () => envelope,
            write: (p) => {
              envelope = { ...envelope, ...p };
              persist();
            },
            change: status,
          });
          sync.stopped = true;
          sync.status = "offline";
          if (state().draft) state().draft.paused = true;
          $("#account").textContent = identity.email;
          $("#checkin").disabled = false;
          render();
          return true;
        },
      ),

    "metric-edit": (b) => metricEditor(b.dataset.id),
    "metric-repeat": (b) => metricEditor(b.dataset.id, true),
    "metric-delete": (b) => removeRecord("metric", b.dataset.id),
    "progress-apply": () => {
      try {
        saveProgressFilter(
          {
            period: "custom",
            start: $("#progress-start").value,
            end: $("#progress-end").value,
          },
          "progress-start",
        );
      } catch (e) {
        $("#progress-error").textContent = e.message;
      }
    },
    "metrics-csv": () => {
      const report = progressReport();
      if (!report.metrics.length) return;
      const url = URL.createObjectURL(
        new Blob([C.metricsCSV(report.metrics)], {
          type: "text/csv;charset=utf-8",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `stride-metrics-${report.range.start}-${report.range.end}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    "calendar-date": (b) => {
      viewDate = b.dataset.date;
      render();
    },
    unschedule: (b) => {
      commit((s) => {
        s.schedule = s.schedule.filter((x) => x.id !== b.dataset.id);
      });
      render();
    },
    program: () =>
      modal(
        "Программа на 4 недели",
        select(
          "program",
          "Направление",
          ["flexible", "balanced", "strength", "split"],
          state().program,
        )
          .replace(">flexible<", ">Гибкий план<")
          .replace(">balanced<", ">Баланс · 2 силовых дня<")
          .replace(">strength<", ">Сила · 3 дня<")
          .replace(">split<", ">Ноги / верх / всё тело<") +
          "<p>Первая неделя — знакомство, вторая и третья — рабочий ритм, четвёртая — меньше кругов. Уровень не повышается автоматически. История и дополнительные комплексы сохраняются.</p>",
        (f) =>
          commit((s) => {
            s.program = f.get("program");
            s.programStart = C.dateKey();
            if (s.program !== "flexible")
              s.preferences.weekdays =
                s.program === "balanced" ? [0, 3] : [0, 2, 4];
          }),
      ),

    "routine-editor": (b) => routineEditor(b.dataset.id),
    "routine-start": (b) =>
      launchPlan(state().routines.find((r) => r.id === b.dataset.id).plan),
    "routine-schedule": (b) =>
      modal(
        "Добавить комплекс в календарь",
        input("date", "Дата", "date", C.dateKey(), "required"),
        (f) =>
          commit((s) => {
            s.schedule.push({
              id: C.uid(),
              date: f.get("date"),
              routineId: b.dataset.id,
            });
          }),
      ),

    "catalog-reset": () => {
      exerciseGroup =
        exerciseLevel =
        exerciseEquipment =
        exerciseCategory =
          "Все";
      exerciseQuery = "";
      render();
      $("#catalog-search").focus();
    },
    "exercise-session": (b) => {
      const id = b.dataset.exercise,
        e = exercise[id];
      if (state().draft) {
        toast("Сначала завершите или отмените текущее занятие.");
        return;
      }
      modal(
        e.name,
        `${StrideIllustration(id)}<p>${e.cue}</p><p>Необходимо: ${label[e.equipment]}. Уровень: ${label[e.level]}.</p>`,
        () => {
          const p = {
            duration: 8,
            rounds: 1,
            mode: "Quick",
            place: state().preferences.place,
            exercises: [id],
            reason: "Выбранное упражнение",
          };
          const ok = commit((s) => {
            s.draft = {
              id: C.uid(),
              kind: "movement",
              date: C.dateKey(),
              index: 0,
              elapsed: 0,
              rest: 0,
              paused: false,
              plan: p,
              details: [],
              swaps: {},
              stepLeft: StrideTraining.steps(p)[0].seconds * 1000,
              skipped: [],
            };
            event(s, "workout_started");
          });
          if (ok) {
            lastTick = Date.now();
            go("movement");
          }
          return ok;
        },
        "Подтверждаю оборудование · начать",
      );
    },
    "export-replica": (b) => {
      const copy = disk.copies(identity.userId)[Number(b.dataset.index)];
      if (copy) download(C.validate(copy.value.state), "stride-tab-copy");
    },
    reconnect: authenticate,
    "close-modal": () => $("#modal").close(),
    checkin: (b) => checkin(b.dataset.date || C.dateKey()),
    "day-settings": () => daySettings(),
    "edit-day": (b) => daySettings(b.dataset.date),
    preferences: () => preferences(),
    onboarding,
    quick: () => {
      commit((s) => {
        s.daySettings[C.dateKey()] = { mode: "movement", minutes: 8 };
      });
      render();
    },
    start: () => start(),
    resume,
    pause,
    finish,
    next: () => advanceStep(false),
    "skip-step": () => advanceStep(true),
    "skip-rest": () => {
      commit((s) => {
        s.draft.rest = 0;
      });
      render();
    },
    "swap-exercise": () => {
      commit((s) => {
        s.draft.swaps[s.draft.index] = !s.draft.swaps[s.draft.index];
      });
      render();
    },
    discard: () =>
      modal(
        "Отменить незавершённое занятие?",
        "<p>Оно не попадёт в историю. Уже сохранённые занятия останутся.</p>",
        () =>
          commit((s) => {
            s.draft = null;
          }),
        "Отменить занятие",
      ),
    "start-mind": (b) => start("mindfulness", Number(b.dataset.minutes)),
    history: () => go("progress"),
    "manual-session": () => editSession(),
    "edit-session": (b) => editSession(b.dataset.id),
    "delete-session": (b) => removeRecord("session", b.dataset.id),
    "delete-log": (b) => removeRecord("log", b.dataset.date),
    "add-resource": () => resource(),
    "edit-resource": (b) => resource(b.dataset.id),
    "delete-resource": (b) => removeRecord("resource", b.dataset.id),
    "food-settings": foodSettings,
    "swap-meal": (b) => {
      const i = Number(b.dataset.slot);
      commit((s) => {
        s.mealSwaps[i] = ((s.mealSwaps[i] || 0) + 1) % mealOptions(i).length;
      });
      render();
    },
    nourishment: () => {
      commit((s) => {
        const key = C.dateKey() + "-1";
        s.checks[key] = !s.checks[key];
      });
      render();
    },
    "copy-shopping": async () => {
      const { items } = shopping();
      const text = Object.entries(items)
        .map(([n, v]) => `${n} — ${v.q} ${v.unit}`)
        .join("\n");
      try {
        await navigator.clipboard.writeText(text);
        toast("Список скопирован.");
      } catch {
        modal(
          "Список покупок",
          `<textarea rows="12" readonly aria-label="Список для копирования">${esc(text)}</textarea>`,
          null,
        );
      }
    },
    "export-cloud-raw": async () => {
      const r = await fetch("/api/journal/raw", {
        headers: { "X-Stride-User": identity.userId },
        cache: "no-store",
      });
      if (!r.ok) throw Error("Не удалось скачать облачную копию.");
      const raw = await r.text();
      const u = URL.createObjectURL(
        new Blob([raw], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = u;
      a.download = "stride-cloud-recovery.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 1000);
    },
    export: exportFile,
    import: () => $("#import-file").click(),
    "export-backup": (b) => {
      const copy = envelope.backups[Number(b.dataset.index)];
      download(C.validate(copy.state), "stride-backup");
    },
    "legacy-import": () => {
      try {
        const raw = JSON.parse(localStorage.getItem("stride-v1"));
        importPreview(raw, "До переноса старого журнала");
      } catch (e) {
        toast(e.message);
      }
    },
    "sync-now": () => sync.refresh(),
    conflict,
    reminders: () => {
      const p = state().preferences;
      modal(
        "Мягкое напоминание",
        `${input("time", "Время устройства", "time", p.reminder, "required")}${select(
          "enabled",
          "Напоминать",
          ["Off", "On"],
          p.reminderOn ? "On" : "Off",
        )
          .replace(">Off<", ">Выключено<")
          .replace(
            ">On<",
            ">Включено<",
          )}<p>Напоминание появляется только при открытой и видимой вкладке, в выбранные дни движения. Не показывается после выполненного занятия. Фоновые push-уведомления пока не поддерживаются.</p>`,
        (f) =>
          commit((s) => {
            s.preferences.reminder = f.get("time");
            s.preferences.reminderOn = f.get("enabled") === "On";
          }),
      );
    },
    feedback: () =>
      modal(
        "Сообщение о проблеме",
        `${select("category", "Что произошло", ["Plan", "Saving", "Content", "Other"], "Other")}${input("message", "Опишите проблему без личных данных", "text", "", 'maxlength="1000" required')}`,
        (f) => {
          const text = `Stride v3 · ${pages[page]} · ${f.get("category")}\n${f.get("message")}\nСтатус: ${sync.status}`;
          modal(
            "Скопируйте сообщение",
            `<textarea rows="8" readonly aria-label="Сообщение">${esc(text)}</textarea>`,
            null,
          );
          return false;
        },
        "Сформировать",
      ),
    "delete-data": () =>
      modal(
        "Удалить записи этого аккаунта?",
        `<p>Это очистит журнал и локальные снимки. Другие устройства получат конфликт вместо молчаливого восстановления старых данных.</p>${buttons("export", "Сначала экспортировать", "button outline")}${input("confirm", "Введите УДАЛИТЬ", "text", "", "required")}`,
        async (f) => {
          if (f.get("confirm") !== "УДАЛИТЬ") throw Error("Введите УДАЛИТЬ.");
          if (sync.busy || sync.conflict || envelope.dirty)
            throw Error("Сначала синхронизируйте журнал и разрешите конфликт.");
          const r = await api("DELETE", { revision: envelope.revision });
          envelope = {
            state: C.defaults(),
            revision: r.revision,
            generation: envelope.generation + 1,
            dirty: false,
            backups: [],
          };
          disk.clear(identity.userId);
          localStorage.removeItem("stride-progress:" + identity.userId);
          progressFilters.delete(identity.userId);
          StrideVault.clear();
          undo = null;
          $("#undo").hidden = true;
          persist();
          render();
          return true;
        },
        "Удалить",
      ),
    undo: () => {
      if (
        !undo ||
        undo.userId !== identity.userId ||
        undo.generation !== envelope.generation
      )
        return toast(
          "После удаления появились новые изменения. Используйте резервную копию.",
        );
      const restored = undo.state;
      commit((s) => {
        Object.assign(s, restored);
      });
      undo = null;
      $("#undo").hidden = true;
      render();
    },
  };
  document.addEventListener("click", async (e) => {
    if (e.target.closest("a.skip")) {
      e.preventDefault();
      $("#content").focus();
      return;
    }
    const b = e.target.closest("[data-action]");
    if (!b) return;
    const action = b.dataset.action;
    if (
      locked &&
      !["reconnect", "offline-unlock", "close-modal"].includes(action)
    )
      return;
    try {
      if (modalAction && b.closest("#modal")) {
        const handled = [
          "export-cloud",
          "choose-cloud",
          "choose-local",
        ].includes(action);
        if (handled) {
          await modalAction(action, b);
          return;
        }
      }
      await actions[action]?.(b);
    } catch (err) {
      toast(err.message);
    }
  });
  $("#modalform").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!formHandler) return;
    const handler = formHandler;
    try {
      const result = await handler(new FormData(e.target));
      if (result !== false && formHandler === handler) {
        $("#modal").close();
        render();
        toast(typeof result === "string" ? result : "Сохранено.");
      }
    } catch (err) {
      $("#form-error").textContent = err.message;
    }
  });
  document.addEventListener("change", async (e) => {
    if (locked) return;
    const t = e.target;
    if (t.id === "plan-month" && /^\d{4}-\d{2}$/.test(t.value)) {
      planMonth = t.value;
      render();
      return;
    }
    if (t.id === "catalog-category") {
      exerciseCategory = t.value;
      render();
      $("#catalog-category").focus();
      return;
    }
    if (t.id === "catalog-group") {
      exerciseGroup = t.value;
      render();
      return;
    }
    if (t.id === "catalog-level") {
      exerciseLevel = t.value;
      render();
      return;
    }
    if (t.id === "catalog-equipment") {
      exerciseEquipment = t.value;
      render();
      return;
    }
    if (t.id === "history-date") {
      if (C.validDate(t.value) && t.value <= C.dateKey()) {
        viewDate = t.value;
        render();
      }
    } else if (t.id === "history-period") {
      const range = C.progressRange(state(), progressFilter());
      saveProgressFilter(
        { period: t.value, start: range.start, end: range.end },
        t.id,
      );
    } else if (t.id === "progress-kind") {
      saveProgressFilter({ kind: t.value }, t.id);
    } else if (t.id === "progress-metric") {
      saveProgressFilter({ metric: t.value }, t.id);
    } else if (t.dataset.shop) {
      commit((s) => {
        s.shopping[t.dataset.shop] = t.checked;
      });
    } else if (t.id === "import-file") {
      try {
        const file = t.files[0];
        if (!file) return;
        if (file.size > C.MAX_BYTES) throw Error("Файл превышает 850 КБ.");
        importPreview(JSON.parse(await file.text()));
      } catch (err) {
        toast(err.message);
      }
    }
  });
  document.addEventListener("input", (e) => {
    if (e.target.id === "catalog-search") {
      exerciseQuery = e.target.value;
      const position = e.target.selectionStart;
      render();
      $("#catalog-search").focus({ preventScroll: true });
      $("#catalog-search").setSelectionRange(position, position);
      return;
    }
    if (e.target.id === "library-search") {
      libraryQuery = e.target.value;
      const start = e.target.selectionStart;
      render();
      $("#library-search").focus();
      $("#library-search").setSelectionRange(start, start);
    }
  });
  window.addEventListener("hashchange", () => {
    render();
    $("#content").focus();
    window.scrollTo(0, 0);
  });
  window.addEventListener("online", () => {
    if (locked) authenticate();
    else sync.refresh();
  });
  window.addEventListener("storage", (e) => {
    if (locked || e.key !== accountKey(identity.userId)) return;
    if (envelope.dirty || sync.busy) {
      toast(
        "Облако обновилось в другой вкладке. Ваша отдельная копия сохранена.",
      );
      return;
    }
    sync.refresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (locked) return;
      if (state().draft) pause();
      locked = true;
      $("#content").innerHTML =
        '<div class="empty">Проверяем аккаунт при возвращении…</div>';
      if ($("#modal").open) $("#modal").close();
    } else authenticate();
  });
  window.addEventListener("beforeunload", (e) => {
    if (!locked && state().draft)
      commit((s) => {
        s.draft.paused = true;
      });
    if (envelope?.dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  setInterval(() => {
    const now = Date.now(),
      delta = Math.max(0, Math.min(2000, now - lastTick));
    lastTick = now;
    if (locked || document.hidden) return;
    const s = state(),
      w = s.draft;
    if (w && !w.paused) {
      if (w.rest) w.rest = Math.max(0, w.rest - delta);
      else {
        w.elapsed += delta;
        if (w.kind === "movement" && w.plan.structured)
          w.stepLeft = Math.max(0, (w.stepLeft || 0) - delta);
      }
      tickCount++;
      if (tickCount % 5 === 0) {
        commit(() => {});
      }
      if (w.kind === "mindfulness" && w.elapsed >= w.plan.duration * 60000) {
        commit((s) => {
          s.sessions.push({
            id: w.id,
            date: w.date,
            kind: "mindfulness",
            minutes: w.plan.duration,
            effort: "Comfortable",
            fit: 3,
          });
          s.draft = null;
          event(s, "mindfulness_completed");
        });
        render();
        toast("Пауза завершена. Время сохранено.");
        return;
      }
      const stepClock = $("#step-countdown");
      if (stepClock)
        stepClock.textContent = Math.ceil((w.stepLeft || 0) / 1000) + " с";
      const clock = $("#session-clock");
      if (clock)
        clock.textContent = `${Math.floor(w.elapsed / 60000)}:${String(Math.floor(w.elapsed / 1000) % 60).padStart(2, "0")}`;
      const rest = $("#rest-label");
      if (rest)
        rest.textContent = w.rest
          ? "Отдых · " + Math.ceil(w.rest / 1000) + " с"
          : "Выполняйте в своём темпе";
      const next = $('[data-action="next"]');
      if (next) next.disabled = !!w.rest;
      const mind = $("#mind-time");
      if (mind)
        mind.textContent =
          Math.max(0, Math.ceil((w.plan.duration * 60000 - w.elapsed) / 1000)) +
          " с";
    }
    const date = C.dateKey();
    if ($("#date").dataset.day !== date) {
      $("#date").dataset.day = date;
      render();
    }
    const hm = `${String(new Date().getHours()).padStart(2, "0")}:${String(new Date().getMinutes()).padStart(2, "0")}`;
    if (
      s.preferences.reminderOn &&
      hm === s.preferences.reminder &&
      s.lastReminder !== date &&
      C.dayPlan(s).mode !== "Rest" &&
      !s.sessions.some((l) => l.date === date && l.kind === "movement")
    ) {
      commit((s) => {
        s.lastReminder = date;
      });
      toast("Немного времени для себя? Ваш посильный план готов.");
    }
  }, 1000);
  $("#checkin").addEventListener("click", () => {
    if (!locked) checkin();
  });
  lock("Подключаем ваш журнал…");
  authenticate();
  if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("/sw.js").catch(() => {});
})();
