import {watchRefresh,refreshIntervals} from '../network-refresh.mjs?v=26.11.42';
import {bindTaskDraft,clearTaskPreferences} from './task-draft.mjs?v=26.11.25';
import {guideMissing} from './guided-fields.mjs?v=26.11.16';
import {allowedStage,planningPanel,bindPlanning,schedulesPanel,bindSchedules,bindWorkload} from './task-planning.mjs?v=0.3.2';
function createTasksViews(appContext) {
  function taskMemberEditor(staff, members = [], project = false, creator = "") {
    staff = project ? staff : staff.filter((p) => p.id !== creator);
    const chosen = new Map(project ? members.map((id) => [id, "member"]) : members.map((x) => [x.id, x.kind]));
    const list = [...staff, ...[...chosen.keys()].filter((id) => !staff.some((x) => x.id === id)).map((id) => ({ id, name: members.find((m) => m.id === id)?.name || id }))];
    return `<fieldset class="task-members-editor" data-picker-group="${project ? "multiple" : "exclusive"}"><legend>${project ? "Участники проекта" : "Участники задачи"}</legend>${project ? appContext.pickerMarkup(list, [...chosen.keys()], "member", "Участники", appContext.esc) : appContext.pickerMarkup(list, [...chosen].filter((x) => x[1] === "coexecutor").map((x) => x[0]), "coexecutor", "Соисполнители", appContext.esc) + appContext.pickerMarkup(list, [...chosen].filter((x) => x[1] === "observer").map((x) => x[0]), "observer", "Наблюдатели", appContext.esc)}<p class="muted picker-help">${project ? "Участники видят задачи проекта." : "Соисполнители помогают выполнять задачу, наблюдатели следят за ней."}</p></fieldset>`;
  }
  const selectedTaskMembers = (f) => ["coexecutor", "observer"].flatMap((kind) => appContext.picked(f, kind).filter((id) => id !== f.elements.assigneeId?.value).map((id) => ({ id, kind })));
  function checklistEditor(items = []) {
    return `<div class="cl-check-editor"><textarea name="checklist" hidden aria-hidden="true" tabindex="-1" maxlength="10040">${appContext.esc(items.join("\n"))}</textarea><div data-check-rows></div><button type="button" data-check-add>＋ Добавить пункт</button></div>`;
  }
  function bindChecklistEditor(form) {
    const box = form?.querySelector(".cl-check-editor");
    if (!box) return;
    const raw = form.elements.checklist, rows = box.querySelector("[data-check-rows]"), add = box.querySelector("[data-check-add]");
    const sync = () => {
      raw.value = [...rows.querySelectorAll("input")].map((x) => x.value.trim()).filter(Boolean).join("\n");
      add.disabled = rows.children.length >= 40;
    };
    function append(title = "", focus = false) {
      if (rows.children.length >= 40) return;
      const line = document.createElement("div");
      line.className = "cl-check-editor-row";
      line.innerHTML = '<span class="cl-check-outline" aria-hidden="true"></span><input maxlength="250" aria-label="Пункт чек-листа" placeholder="Что сделать?"><button type="button" aria-label="Удалить пункт">×</button>';
      const input = line.querySelector("input");
      input.value = title;
      input.oninput = sync;
      input.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (input.value.trim()) append("", true);
        }
      };
      line.querySelector("button").onclick = () => {
        line.remove();
        sync();
      };
      rows.append(line);
      sync();
      if (focus) input.focus();
    }
    function refresh() {
      const values = appContext.checkLines(raw.value);
      rows.replaceChildren();
      for (const title of values) append(title);
      sync();
    }
    add.onclick = () => append("", true);
    refresh();
    return refresh;
  }
  function taskFields(cat, data, t = {}, editable = true, checklist = true) {
    const participants = !checklist || appContext.user.owner || !appContext.user.policy?.actions || appContext.user.policy.actions["task.members"] ? taskMemberEditor(data.staff, t.members || [], false, t.creatorId || appContext.user.id) : "";
    const links = editable ? `<details class="task-extra task-links-fields" ${t.projectId || t.flowId ? "open" : ""}><summary><span>Проект и поток</span></summary><div class="plus-grid">${appContext.choose("Проект", "projectId", appContext.listPairs(cat.projects), t.projectId, "Без проекта")}${appContext.choose("Поток", "flowId", appContext.listPairs(cat.flows), t.flowId, "Без потока")}</div></details>` : "";
    return `<div class="task-form-main">${appContext.field("Что нужно сделать", 'name="title" required minlength="3" maxlength="160" placeholder="Коротко и по делу" value="' + appContext.esc(t.title) + '"')}<label class="lab task-form-description">Описание<textarea name="description" rows="3" maxlength="4000" placeholder="Детали, ожидаемый результат, важные условия">${appContext.esc(t.description)}</textarea></label></div><div class="task-form-assignment"><div class="task-assignee-field">${appContext.choose("Исполнитель", "assigneeId", appContext.listPairs(data.staff), t.assigneeId, "Выбрать исполнителя")}${!t.id && checklist && data.staff.some((p) => p.id === appContext.user.id) ? '<button type="button" class="task-assign-self" data-assign-self>Назначить себе</button>' : ""}</div><div class="plus-grid">${appContext.field("Срок", 'name="due" type="date" value="' + appContext.esc(t.due) + '"')}<label class="lab">Приоритет<select name="priority">${appContext.options(appContext.priorities.map((x) => [x, x]), t.priority || "Обычный")}</select></label></div></div><div class="task-form-options">${participants ? '<details class="task-extra task-people" ' + (t.members?.length ? "open" : "") + "><summary><span>Соисполнители и наблюдатели</span></summary>" + participants + "</details>" : ""}${links}${checklist && (appContext.user.owner || !appContext.user.policy?.actions || appContext.user.policy.actions["task.check.add"]) ? `<details class="task-extra task-checklist-fields" ${(t.checklist || []).length ? "open" : ""}><summary><span>Чек-лист</span><small>Шаги, если работа состоит из частей</small></summary>${checklistEditor(t.checklist || [])}</details>` : ""}</div>`;
  }
    function bindProjectFlows(form, cat) {
    const project = form?.elements.projectId, flow = form?.elements.flowId;
    if (!project || !flow) return;
    function filter() {
      for (const option of flow.options) {
        const item = cat.flows.find((f) => f.id === option.value);
        option.hidden = !!(project.value && item?.project_id && item.project_id !== project.value);
      }
      if (!flow.disabled && flow.selectedOptions[0]?.hidden) {
        flow.value = "";
        flow.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    function inherit() {
      const item = cat.flows.find((f) => f.id === flow.value);
      if (!project.disabled && !project.value && item?.project_id && [...project.options].some((o) => o.value === item.project_id)) {
        project.value = item.project_id;
        project.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    project.addEventListener("change", filter);
    flow.addEventListener("change", inherit);
    filter();
    inherit();
  }
  function stagesEditor(stages) {
    return `<section id="stageEditor" class="stage-editor" aria-labelledby="stageEditorTitle"><div class="task-form-section-head"><span class="task-detail-kicker">Маршрут работы</span><h3 id="stageEditorTitle">Стадии доски</h3><details class="cl-context-info"><summary>Информация</summary><p>Порядок слева направо повторяет реальный путь задачи. Системный статус управляет проверкой и завершением.</p></details></div><div id="stageRows" class="stage-rows">${stages.map(stageEditorRow).join("")}</div><button type="button" id="addStage">＋ Добавить стадию</button></section>`;
  }
  function stageEditorRow(s) {
    return `<div class="stage-edit" data-stage-id="${appContext.esc(s.id)}"><span class="stage-order-number" aria-hidden="true"></span><label class="stage-color"><span>Цвет</span><input type="color" aria-label="Цвет стадии" value="${appContext.esc(s.color)}"></label><label class="stage-title"><span>Название</span><input aria-label="Название стадии" maxlength="60" required value="${appContext.esc(s.title)}" placeholder="Например: В работе"></label><label class="stage-status"><span>Действие системы</span><select aria-label="Системный статус">${appContext.options(appContext.taskStatus.map((x) => [x, x]), s.status)}</select></label><div class="stage-order"><button type="button" data-stage-up aria-label="Переместить стадию выше" title="Выше">↑</button><button type="button" data-stage-down aria-label="Переместить стадию ниже" title="Ниже">↓</button><button type="button" data-stage-remove aria-label="Удалить стадию" title="Удалить">×</button></div></div>`;
  }
    const taskRoles = [
    ["all", "Все доступные"],
    ["mine", "Мои активные"],
    ["assignee", "Я исполнитель"],
    ["creator", "Я постановщик"],
    ["review", "На моём согласовании"],
    ["coexecutor", "Я соисполнитель"],
    ["observer", "Я наблюдатель"]
  ];
  const taskFilters = /* @__PURE__ */ new Map(), taskViewStores = /* @__PURE__ */ new Map();
  const isLate = (task, today) => task.due && task.due < today && !["Готово", "Отменена"].includes(task.status);
  async function tasksView(ticket, tab = appContext.tasksTab, editing = null, container = appContext.taskContainer) {
    const kind = container?.kind, id = container?.id;
    const isTasks = tab === "list" || tab === "board";
    const filterKey = JSON.stringify([appContext.user.id, kind, id]);
    if (editing?.mine || editing?.review || editing?.newTask) taskFilters.set(filterKey, { role: editing.review ? "review" : editing.mine ? "mine" : "all", overdue: !!editing.overdue, today: !!editing.today });
    let stored = {};
    try {
      stored = JSON.parse(sessionStorage.getItem("cl-task-filters:" + filterKey)) || {};
    } catch {
    }
    const filters = taskFilters.get(filterKey) || stored;
    if (editing?.mine || editing?.review || editing?.newTask) {
      try {
        sessionStorage.setItem("cl-task-filters:" + filterKey, JSON.stringify(filters));
      } catch {
      }
    }
    const params = new URLSearchParams(id ? { [kind]: id } : {});
    if (isTasks && filters.role && filters.role !== "all") params.set("role", filters.role);
    if (isTasks && filters.overdue) params.set("overdue", "1");
    if (isTasks && filters.today) params.set("today", "1");
    const [data, cat] = await Promise.all([appContext.api("/tasks" + (params.size ? "?" + params : "")), appContext.api("/tasks/catalogue")]);
    if (ticket !== appContext.viewNo) return;
    appContext.tasksTab = tab;
    appContext.taskContainer = container;
    const names = new Map(data.staff.map((p) => [p.id, p.name])), projects = new Map(cat.projects.map((p) => [p.id, p])), flows = new Map(cat.flows.map((p) => [p.id, p]));
    const current = kind === "project" ? projects.get(id) : kind === "flow" ? flows.get(id) : null, project = kind === "project" ? current : projects.get(current?.project_id), stages = appContext.stagesFor(project);
    if (id && !current) {
      appContext.taskContainer = null;
      return tasksView(ticket, "project", null, null);
    }
    const tabs = [["list", "Задачи"], ["board", "Доска"], ["project", "Проекты"], ["flow", "Потоки"], ["template", "Шаблоны"]].filter(([k]) => k !== "template" || cat.create?.template || cat.templates.length);
    const catalogKind = tab, items = cat[{ project: "projects", flow: "flows", template: "templates" }[catalogKind]] || [], r = editing;
    const reload = (t = tab, e = null, c = container) => tasksView(++appContext.viewNo, t, e, c).catch(appContext.error);
    const today = todayTask();
    const card = (t) => {
      const late = isLate(t, today), write = t.canStage, stages2 = appContext.stagesFor(projects.get(t.projectId)), result = t.status === "На проверке" && t.result || t.status === "Готово" && t.result;
      const context = !id && t.projectId ? projects.get(t.projectId)?.title || "Архивный проект" : t.flowId ? flows.get(t.flowId)?.title || "Поток" : "Без проекта";
      return `<article class="task-card-v9" data-priority="${appContext.priorities.indexOf(t.priority)}" ${write ? 'draggable="true"' : ""} data-task-id="${appContext.esc(t.id)}"><div class="task-card-context"><small>${appContext.esc(context)}</small><span class="task-card-status" data-status="${appContext.esc(t.status)}">${appContext.esc(t.status)}</span></div><div class="task-card-copy"><a class="task-title" href="#tasks/${appContext.esc(t.id)}">${appContext.esc(t.title)}</a>${result ? `<p class="task-card-result"><strong>Результат:</strong> ${appContext.esc(result.slice(0, 180))}</p>` : t.description ? `<p>${appContext.esc(t.description.slice(0, 180))}</p>` : ""}</div><div class="task-card-essential"><span class="task-card-date ${late ? "task-late" : ""}">${t.due ? appContext.esc(formatTaskDate(t.due)) : "Без срока"}</span><span class="task-card-person">${appContext.esc(names.get(t.assigneeId) || "Исполнитель не назначен")}</span></div><div class="task-card-footer"><span class="priority-pill p${appContext.priorities.indexOf(t.priority)}">${appContext.esc(t.priority)}</span>${write ? `<label class="task-card-move"><span class="sr-only">Стадия задачи</span><select aria-label="Переместить задачу по стадиям" data-task-stage="${appContext.esc(t.id)}">${appContext.options(stages2.filter((s) => (s.status !== "Отменена" || appContext.user.owner || t.creatorId === appContext.user.id || s.id === appContext.stageOf(t, stages2)?.id) && allowedStage(t, s, t.canApprove ?? (appContext.user.owner || t.creatorId === appContext.user.id))).map((s) => [s.id, s.title]), appContext.stageOf(t, stages2)?.id)}</select></label>` : ""}</div></article>`;
    };
      const catalogTitles = { project: ["Проект", "Общая цель, участники и собственный маршрут стадий"], flow: ["Поток", "Очередь однотипной работы и ответственный за распределение"], template: ["Шаблон", "Готовый состав задачи для быстрого повторного использования"] };
    const catForm = !isTasks && r && (r.id ? r.canEdit || r.canMembers : cat.create?.[catalogKind]) ? `<section class="panel section task-catalog-editor"><div class="task-editor-heading"><div><span class="task-detail-kicker">${r.id ? "Настройка" : "Новая запись"}</span><h2>${appContext.esc(catalogTitles[catalogKind][0])}</h2><p>${appContext.esc(catalogTitles[catalogKind][1])}</p></div><button id="cancelTaskCatalog" type="button">Отмена</button></div><form id="taskCatalogForm" class="task-catalog-form"><section class="task-catalog-general"><h3>Основное</h3>${appContext.field("Название", 'name="title" required maxlength="160" value="' + appContext.esc(r.title) + '" placeholder="Понятное название"')}<label class="lab">Описание<textarea name="description" rows="3" maxlength="4000" placeholder="Для чего нужен и что важно учесть">${appContext.esc(r.description)}</textarea></label></section>${catalogKind === "project" ? (!r.id || r.canEdit ? stagesEditor(appContext.stagesFor(r)) : "") + ((r.id ? r.canMembers : !!appContext.user.owner || !!appContext.user.policy?.actions?.["task.project.members"]) ? `<section class="task-catalog-members"><h3>Участники</h3>${taskMemberEditor(data.staff, r.members || [], true)}</section>` : "") : ""}${catalogKind === "flow" ? `<section class="task-catalog-general"><h3>Как распределяется работа</h3><div class="plus-grid">${appContext.choose("Проект", "projectId", appContext.listPairs(cat.projects), r.project_id, "Без проекта")}${appContext.choose("Ответственный за очередь", "managerId", appContext.listPairs(data.staff), r.manager_id, "Выбрать ответственного")}</div></section>` : ""}${catalogKind === "template" ? `<section class="task-catalog-general"><h3>Что подставлять в новую задачу</h3><div class="plus-grid">${appContext.choose("Исполнитель", "assigneeId", appContext.listPairs(data.staff), r.assignee_id, "Выбирать при создании")}${appContext.choose("Проект", "projectId", appContext.listPairs(cat.projects), r.project_id, "Без проекта")}${appContext.choose("Поток", "flowId", appContext.listPairs(cat.flows), r.flow_id, "Без потока")}<label class="lab">Приоритет<select name="priority">${appContext.options(appContext.priorities.map((x) => [x, x]), r.priority || "Обычный")}</select></label></div></section><section class="task-catalog-general"><div class="task-form-section-head"><h3>Чек-лист</h3><details class="cl-context-info"><summary>Информация</summary><p>Эти шаги попадут в каждую задачу, созданную из шаблона.</p></details></div>${checklistEditor(r.checklist || [])}</section>` : ""}<div class="task-editor-submit"><button type="submit" class="primary">${r.id ? "Сохранить настройки" : "Создать"}</button><span>Изменения применятся после сохранения.</span></div></form></section>` : "";
      const newForm = isTasks && data.canCreate ? `<section class="panel section task-new" id="newTaskBox" hidden><form id="newTask" class="task-new-form"><div class="task-editor-heading"><div><span class="task-detail-kicker">Постановка работы</span><h2>Новая задача</h2></div><button type="button" id="closeNewTask" aria-label="Закрыть создание задачи">Отмена</button></div>${cat.templates.length ? `<div class="task-template-choice">${appContext.choose("Начать с шаблона", "templateId", appContext.listPairs(cat.templates), "", "Без шаблона")}<span>Название, описание, исполнитель и шаги подставятся автоматически.</span></div>` : ""}${taskFields(cat, data, { projectId: project?.id, flowId: kind === "flow" ? id : null }, true)}${data.canSetApproval !== false ? '<label class="task-approval-choice"><input type="checkbox" name="requireApproval"><span><strong>Проверять результат</strong><small>Постановщик примет работу перед завершением</small></span></label>' : ""}<div class="task-editor-submit"><button type="submit" class="primary">Создать задачу</button><span>После создания откроется карточка работы.</span></div></form></section>` : "";
      const catalogList = !isTasks ? `<section class="task-catalog-grid" aria-label="${appContext.esc(catalogTitles[catalogKind][0])}ы">${items.map((x) => {
      const total = x.total ?? data.tasks.filter((t) => t[catalogKind === "project" ? "projectId" : "flowId"] === x.id).length;
      const open = x.open ?? data.tasks.filter((t) => t[catalogKind === "project" ? "projectId" : "flowId"] === x.id && !["Готово", "Отменена"].includes(t.status)).length;
      const type = catalogKind === "project" ? "Проект" : catalogKind === "flow" ? "Поток задач" : "Шаблон задачи";
      return `<article class="panel task-catalog-card task-catalog-${catalogKind}"><div class="task-catalog-card-top"><span class="task-catalog-type">${type}</span>${catalogKind === "project" ? `<div class="stage-dots" aria-label="Стадии проекта">${appContext.stagesFor(x).map((s) => `<i style="--stage:${appContext.esc(s.color)}" title="${appContext.esc(s.title)}"></i>`).join("")}</div>` : ""}</div><div class="task-catalog-copy"><h2>${appContext.esc(x.title)}</h2><p>${appContext.esc(x.description || (catalogKind === "template" ? "Готовый набор полей и шагов для новой задачи." : "Описание можно добавить в настройках."))}</p></div>${catalogKind === "flow" ? `<div class="task-catalog-meta"><span>Ответственный</span><strong>${appContext.esc(names.get(x.manager_id) || "Не назначен")}</strong></div>` : ""}${catalogKind !== "template" ? `<div class="task-catalog-numbers"><span><strong>${total}</strong> всего</span><span><strong>${open}</strong> в работе</span>${x.overdue ? `<span class="task-late"><strong>${x.overdue}</strong> просрочено</span>` : ""}</div>` : `<div class="task-catalog-meta"><span>Состав</span><strong>${x.checklist?.length || 0} шагов · ${appContext.esc(x.priority || "Обычный")}</strong></div>`}<div class="task-catalog-actions">${catalogKind === "template" ? `<button type="button" data-template-use="${appContext.esc(x.id)}" class="primary">Создать задачу</button>` : `<button type="button" class="primary" data-catalog-open="${appContext.esc(x.id)}">Открыть</button>`}${x.canEdit || x.canMembers ? `<button data-catalog-edit="${appContext.esc(x.id)}">Настроить</button>` : ""}${x.canArchive ? `<button data-catalog-archive="${appContext.esc(x.id)}" class="task-archive-action" aria-label="Архивировать ${appContext.esc(x.title)}" title="В архив">Архив</button>` : ""}</div></article>`;
    }).join("") || `<div class="panel section task-empty-state task-catalog-empty"><span class="task-detail-kicker">${appContext.esc(catalogTitles[catalogKind][0])}ы</span><h2>${catalogKind === "project" ? "Соберите первый проект" : catalogKind === "flow" ? "Создайте первый поток" : "Сохраните первый шаблон"}</h2><p>${cat.create?.[catalogKind] ? catalogTitles[catalogKind][1] + "." : "Доступные записи появятся здесь."}</p></div>`}</section>` : "";
      const viewTitle = current?.title || { project: "Проекты", flow: "Потоки", template: "Шаблоны" }[tab] || "Задачи";
    const viewDescription = current?.description || (kind === "flow" ? "Очередь задач и ответственный за её распределение." : tab === "project" ? "Общие цели, команда и маршрут работы по стадиям." : tab === "flow" ? "Однотипная работа, которую удобно передавать ответственному за очередь." : tab === "template" ? "Готовые настройки для повторяющихся задач и автоматического расписания." : "Вся работа команды: от постановки до принятого результата.");
    const advancedActive = ["taskStatusFilter", "taskPriorityFilter", "taskProjectFilter"].some((key) => filters[key]);
    appContext.layout(`<header class="task-head"><div class="task-heading-copy">${id ? `<button type="button" id="taskBack" class="task-back">← ${kind === "project" ? "Все проекты" : "Все потоки"}</button>` : '<span class="task-detail-kicker">Рабочее пространство</span>'}<h1>${appContext.esc(viewTitle)}</h1><p>${appContext.esc(viewDescription)}</p></div>${newForm ? '<button type="button" class="primary task-create" id="openNewTask">＋ <span>Новая задача</span></button>' : !isTasks && cat.create?.[catalogKind] ? '<button type="button" class="primary task-create" id="newCatalog" aria-label="Создать">＋ <span>Создать</span></button>' : ""}</header><nav class="task-tabs" aria-label="Разделы задач">${(id ? tabs.slice(0, 2) : tabs).map(([k, t]) => `<button type="button" data-task-tab="${k}" aria-pressed="${tab === k}">${id && k === "list" ? "Список" : t}</button>`).join("")}${project && (project.canEdit || project.canMembers) ? '<button id="editProjectStages" class="task-project-settings">Настроить проект</button>' : ""}</nav>${newForm}${isTasks ? `<section class="task-controls panel" aria-label="Поиск и фильтры задач"><div class="task-control-main"><label class="lab task-search">Поиск<input id="taskFilter" type="search" placeholder="Название или описание задачи" autocomplete="off"></label><label class="lab task-role-filter">Показать<select id="taskRole">${appContext.options(taskRoles, filters.role || "all")}</select></label></div><div class="task-quick-filters" aria-label="Быстрые фильтры"><button type="button" id="taskOverdue" aria-pressed="${!!filters.overdue}">Просроченные</button><button type="button" id="taskToday" aria-pressed="${!!filters.today}">На сегодня</button><a href="#notifications?category=tasks&amp;state=unread">Уведомления</a></div><details class="task-advanced" ${advancedActive ? "open" : ""}><summary>Фильтры и сортировка</summary><div class="task-filters"><label class="lab">Статус<select id="taskStatusFilter"><option value="">Все статусы</option>${appContext.options(appContext.taskStatus.map((s2) => [s2, s2]))}</select></label><label class="lab">Приоритет<select id="taskPriorityFilter"><option value="">Любой</option>${appContext.options(appContext.priorities.map((s2) => [s2, s2]))}</select></label><label class="lab">Сортировка<select id="taskSort">${appContext.options([["due", "Сначала ближайший срок"], ["priority", "Сначала важные"], ["updated", "Последние изменения"], ["title", "По названию"]], appContext.taskSort)}</select></label>${!id ? `<label class="lab">Проект<select id="taskProjectFilter"><option value="">Все проекты</option>${appContext.options(appContext.listPairs(cat.projects))}</select></label>` : ""}</div></details><div class="task-control-footer"><div class="task-stats" id="taskStats" aria-live="polite"></div><div class="task-planning-tools"><details class="task-saved-views" id="taskSavedViews"><summary>Сохранённые фильтры <span id="taskSavedCount"></span></summary><div><label class="lab">Набор фильтров<select id="taskViewSelect"><option value="">Выбрать сохранённый набор</option></select></label><div class="row"><label class="lab">Название текущего набора<input id="taskViewName" maxlength="40" placeholder="Например: мои срочные"></label><button type="button" id="taskViewSave">Сохранить</button><button type="button" id="taskViewDelete" disabled>Удалить</button></div><p class="muted">Набор хранится только в этом браузере.</p></div></details><button type="button" id="workloadToggle" aria-expanded="false">Загрузка команды</button>${tab === "list" ? '<button type="button" id="bulkToggle" aria-pressed="false">Выбрать несколько</button>' : ""}<button type="button" id="taskReset" class="task-reset">Сбросить</button></div></div><div id="workloadRows" hidden></div>${tab === "list" ? '<div id="bulkBar" class="task-bulk-bar" hidden><span id="bulkCount">Выбрано: 0</span><select id="bulkStatus" aria-label="Новый статус"><option>В работе</option><option>На проверке</option><option>Готово</option><option>Отменена</option></select><button type="button" id="bulkVisible">Выбрать видимые</button><button type="button" id="bulkApply" class="primary" disabled>Применить</button><button type="button" id="bulkClear">Снять выбор</button></div><div id="bulkReport" role="status" hidden></div>' : ""}</section>${data.truncated ? '<p class="muted">Показаны последние 500 задач. Откройте конкретный проект, чтобы сузить выборку.</p>' : ""}<div id="taskResults" class="section task-results"></div>` : catForm + (cat.truncated?.[catalogKind] ? '<p class="muted">Показано 200 доступных записей каталога.</p>' : "") + catalogList + (catalogKind === "template" ? schedulesPanel(appContext, { ...cat, createTask: data.canSchedule ?? data.canCreate }, todayTask()) : "")}`);
    appContext.root.querySelectorAll("[data-task-tab]").forEach((b) => b.onclick = () => {
      const next = b.dataset.taskTab;
      if (next === tab) return;
      if (id) {
        reload(next, null, container);
        return;
      }
      const path = next === "list" ? "tasks" : "tasks?tab=" + next;
      if (location.hash === "#" + path) reload(next, null, null);
      else location.hash = path;
    });
    if (appContext.$("taskBack")) appContext.$("taskBack").onclick = () => {
      appContext.tasksTab = kind;
      appContext.taskContainer = null;
      const back = "#tasks?tab=" + kind;
      if (location.hash !== back) location.hash = back;
      else reload(kind, null, null);
    };
    if (appContext.$("editProjectStages")) appContext.$("editProjectStages").onclick = () => reload("project", project, null);
    if (isTasks) {
      bindWorkload(appContext, params);
      let bulkMode = false, visibleTasks = [];
      const selected = /* @__PURE__ */ new Set(), bulkBar = appContext.$("bulkBar");
      const updateBulk = () => {
        if (!bulkBar) return;
        appContext.$("bulkCount").textContent = "Выбрано: " + selected.size;
        appContext.$("bulkApply").disabled = !selected.size;
        appContext.$("bulkVisible").disabled = !visibleTasks.some((t) => t.canStage && !selected.has(t.id));
      };
      if (bulkBar) {
        const toggle = appContext.$("bulkToggle");
        toggle.onclick = () => {
          bulkMode = !bulkMode;
          bulkBar.hidden = !bulkMode;
          toggle.setAttribute("aria-pressed", String(bulkMode));
          if (!bulkMode) selected.clear();
          draw();
          updateBulk();
        };
        appContext.$("bulkClear").onclick = () => {
          selected.clear();
          draw();
          updateBulk();
        };
        appContext.$("bulkApply").onclick = appContext.run(appContext.$("bulkApply"), async () => {
          if (!selected.size) return;
          const status = appContext.$("bulkStatus").value;
          if (!confirm("Изменить статус " + selected.size + " задач?")) return;
          const r2 = await appContext.api("/tasks/bulk-status", { status, tasks: data.tasks.filter((t) => selected.has(t.id)).map((t) => ({ id: t.id, version: t.version })) });
          const failed = r2.results.filter((x) => !x.ok);
          if (failed.length) alert("Обновлено: " + (r2.results.length - failed.length) + "; не изменено: " + failed.map((x) => (data.tasks.find((t) => t.id === x.id)?.title || "Задача") + " — " + x.error).join("; "));
          await reload();
        });
        appContext.$("bulkVisible").onclick = () => {
          for (const task of visibleTasks) {
            if (selected.size >= 30) break;
            if (task.canStage) selected.add(task.id);
          }
          draw();
          updateBulk();
        };
      }
      const filterControls = ["taskFilter", "taskStatusFilter", "taskPriorityFilter", "taskProjectFilter", "taskSort"];
      for (const key of filterControls) {
        const el = appContext.$(key);
        if (el && filters[key] != null) el.value = filters[key];
      }
      const saveFilters = () => {
        taskFilters.set(filterKey, filters);
        try {
          sessionStorage.setItem("cl-task-filters:" + filterKey, JSON.stringify(filters));
        } catch {
        }
      };
      appContext.$("taskRole").onchange = (e) => {
        filters.role = e.target.value;
        saveFilters();
        reload();
      };
      appContext.$("taskOverdue").onclick = () => {
        filters.overdue = !filters.overdue;
        if (filters.overdue) filters.today = false;
        saveFilters();
        reload();
      };
      appContext.$("taskToday").onclick = () => {
        filters.today = !filters.today;
        if (filters.today) filters.overdue = false;
        saveFilters();
        reload();
      };
      appContext.$("taskReset").onclick = () => {
        taskFilters.delete(filterKey);
        try {
          sessionStorage.removeItem("cl-task-filters:" + filterKey);
        } catch {
        }
        appContext.taskSort = "due";
        reload();
      };
      const move = async (t, st) => {
        if (!st || appContext.stageOf(t, appContext.stagesFor(projects.get(t.projectId)))?.id === st.id) return;
        await appContext.api("/tasks/" + t.id, { status: st.status, stageId: st.id, result: t.result, version: t.version });
        await reload();
      };
      let dragging = null;
      const draw = () => {
        const today2 = todayTask();
        const term = appContext.$("taskFilter").value.trim().toLowerCase(), status = appContext.$("taskStatusFilter").value, pri = appContext.$("taskPriorityFilter").value, pid = appContext.$("taskProjectFilter")?.value, boardStages = appContext.stagesFor(pid ? projects.get(pid) : project), filtered = appContext.sortTasks(data.tasks.filter((t) => (!term || (t.title + " " + t.description).toLowerCase().includes(term)) && (!status || t.status === status) && (!pri || t.priority === pri) && (!pid || t.projectId === pid)), appContext.taskSort = appContext.$("taskSort").value);
        visibleTasks = filtered;
        appContext.$("taskStats").textContent = `${filtered.length} всего · ${filtered.filter((t) => isLate(t, today2)).length} просрочено`;
        const useProject = !!(project || pid);
        appContext.$("taskResults").innerHTML = tab === "board" ? `<div class="task-board-v9">${boardStages.map((st) => {
          const list = filtered.filter((t) => useProject ? appContext.stageOf(t, boardStages)?.id === st.id : t.status === st.status);
          return `<section class="task-lane-v9" data-lane="${appContext.esc(st.id)}" style="--stage:${appContext.esc(st.color)}"><div class="task-lane-head"><strong>${appContext.esc(st.title)}</strong><span>${list.length}</span></div><div>${list.map(card).join("") || '<p class="task-empty">Нет задач</p>'}</div></section>`;
        }).join("")}</div>` : `<div class="task-list-v9">${filtered.map(card).join("") || `<div class="panel section task-empty-state"><h2>${data.tasks.length ? "Ничего не найдено" : "Задач пока нет"}</h2><p>${data.tasks.length ? "Попробуй изменить фильтры." : data.canCreate ? "Нажми «Новая задача», чтобы назначить работу." : "Назначенные тебе задачи появятся здесь."}</p></div>`}</div>`;
        if (bulkMode) {
          const visible = new Set(filtered.map((t) => t.id));
          for (const id2 of selected) if (!visible.has(id2)) selected.delete(id2);
          appContext.root.querySelectorAll("[data-task-id]").forEach((el) => {
            const t = data.tasks.find((x) => x.id === el.dataset.taskId);
            if (!t?.canStage) return;
            const label = document.createElement("label");
            label.className = "task-bulk-choice";
            const input = document.createElement("input");
            input.type = "checkbox";
            input.checked = selected.has(t.id);
            input.setAttribute("aria-label", "Выбрать " + t.title);
            input.onchange = () => {
              if (input.checked && selected.size >= 30) {
                input.checked = false;
                appContext.error(Error("Не более 30 задач за раз."));
                return;
              }
              if (input.checked) selected.add(t.id);
              else selected.delete(t.id);
              updateBulk();
            };
            label.append(input, document.createTextNode("Выбрать"));
            el.prepend(label);
          });
          updateBulk();
        }
        appContext.root.querySelectorAll("[data-task-stage]").forEach((b) => b.onchange = appContext.run(b, async () => {
          const t = data.tasks.find((x) => x.id === b.dataset.taskStage);
          try {
            await move(t, appContext.stagesFor(projects.get(t.projectId)).find((s) => s.id === b.value));
          } catch (e) {
            draw();
            throw e;
          }
        }));
        appContext.root.querySelectorAll("[draggable=true]").forEach((el) => {
          el.ondragstart = (e) => {
            dragging = el.dataset.taskId;
            e.dataTransfer.setData("text/plain", dragging);
            e.dataTransfer.effectAllowed = "move";
          };
          el.ondragend = () => {
            dragging = null;
            appContext.root.querySelectorAll(".dragover").forEach((l) => l.classList.remove("dragover"));
          };
        });
        appContext.root.querySelectorAll("[data-lane]").forEach((l) => {
          l.ondragover = (e) => {
            if (dragging) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              l.classList.add("dragover");
            }
          };
          l.ondragleave = () => l.classList.remove("dragover");
          l.ondrop = (e) => {
            e.preventDefault();
            l.classList.remove("dragover");
            const t = data.tasks.find((x) => x.id === dragging), target = boardStages.find((s) => s.id === l.dataset.lane);
            dragging = null;
            if (t && target) {
              const dest = useProject ? target : appContext.stagesFor(projects.get(t.projectId)).find((s) => s.status === target.status);
              move(t, dest).catch(appContext.error);
            }
          };
        });
      };
      for (const key of filterControls) {
        const el = appContext.$(key);
        if (el) el.oninput = () => {
          filters[key] = el.value;
          saveFilters();
          draw();
        };
      }
      draw();
      const viewsKey = "cl-task-views:" + appContext.user.id + ":" + filterKey, viewSelect = appContext.$("taskViewSelect"), viewName = appContext.$("taskViewName"), viewDelete = appContext.$("taskViewDelete");
      const readViews = () => {
        let raw = taskViewStores.get(viewsKey) || "[]";
        try {
          raw = localStorage.getItem(viewsKey) || raw;
        } catch {
        }
        try {
          const value = JSON.parse(raw);
          return Array.isArray(value) ? value.filter((x) => x && typeof x.id === "string" && typeof x.name === "string" && x.filters).slice(0, 8) : [];
        } catch {
          return [];
        }
      };
      const writeViews = (views) => {
        taskViewStores.set(viewsKey, JSON.stringify(views));
        try {
          localStorage.setItem(viewsKey, JSON.stringify(views));
        } catch {
        }
      };
      const currentView = () => ({ role: filters.role || "all", overdue: !!filters.overdue, today: !!filters.today, ...Object.fromEntries(filterControls.map((key) => [key, appContext.$(key)?.value || ""])) });
      const renderViews = (selected2 = "") => {
        const views = readViews();
        viewSelect.innerHTML = '<option value="">Выбрать сохранённый набор</option>' + appContext.options(views.map((v) => [v.id, v.name]), selected2);
        viewSelect.value = selected2;
        viewDelete.disabled = !selected2;
        appContext.$("taskSavedCount").textContent = views.length ? "· " + views.length : "";
      };
      viewSelect.onchange = () => {
        const id2 = viewSelect.value, view = readViews().find((v) => v.id === id2);
        viewDelete.disabled = !view;
        if (!view) return;
        const before = JSON.stringify([filters.role, filters.overdue, filters.today]);
        Object.assign(filters, view.filters);
        for (const key of filterControls) {
          const el = appContext.$(key);
          if (el && view.filters[key] != null) el.value = view.filters[key];
        }
        saveFilters();
        if (before !== JSON.stringify([filters.role, filters.overdue, filters.today])) reload();
        else draw();
      };
      appContext.$("taskViewSave").onclick = () => {
        const name = viewName.value.trim();
        if (!name) {
          appContext.error(Error("Введи название набора фильтров."));
          viewName.focus();
          return;
        }
        const views = readViews(), existing = views.find((v) => v.name.toLocaleLowerCase("ru") === name.toLocaleLowerCase("ru")), id2 = existing?.id || (globalThis.crypto?.randomUUID?.() || "view-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2)), entry = { id: id2, name: name.slice(0, 40), filters: currentView() };
        const next = existing ? views.map((v) => v.id === id2 ? entry : v) : [...views, entry];
        if (next.length > 8) {
          appContext.error(Error("Можно сохранить не более 8 наборов. Удали лишний."));
          return;
        }
        writeViews(next);
        renderViews(id2);
        viewName.value = "";
      };
      viewDelete.onclick = () => {
        const id2 = viewSelect.value, view = readViews().find((v) => v.id === id2);
        if (!view || !confirm("Удалить сохранённый набор «" + view.name + "»?")) return;
        writeViews(readViews().filter((v) => v.id !== id2));
        renderViews();
      };
      renderViews();
      let createAttempt = null, draft;
      const f = appContext.$("newTask"), refreshChecklist = bindChecklistEditor(f), open = () => {
        appContext.$("newTaskBox").hidden = false;
        appContext.$("newTaskBox").scrollIntoView({ block: "start" });
        f.elements.title.focus({ preventScroll: true });
      };
      if (f) {
        bindProjectFlows(f, cat);
        const self = f.querySelector("[data-assign-self]");
        if (self) self.onclick = () => {
          f.elements.assigneeId.value = appContext.user.id;
          f.elements.assigneeId.dispatchEvent(new Event("change", { bubbles: true }));
        };
        if (cat.create?.project && f.elements.projectId) guideMissing(appContext, f.elements.projectId, { label: "Создать проект", fields: '<label class="lab">Название<input data-guided-name="title" maxlength="160"></label>', create: async ({ title }) => {
          if (!title) throw Error("Введи название проекта.");
          const r2 = await appContext.api("/tasks/catalogue/project", { title, description: "" });
          cat.projects.push({ id: r2.id, title });
          return { id: r2.id, title };
        } });
        if (cat.create?.flow && f.elements.flowId) guideMissing(appContext, f.elements.flowId, { label: "Создать поток", fields: '<label class="lab">Название<input data-guided-name="title" maxlength="160"></label><label class="lab">Ответственный<select data-guided-name="managerId">' + appContext.options(appContext.listPairs(data.staff), appContext.user.id) + "</select></label>", create: async ({ title, managerId }) => {
          if (!title || !managerId) throw Error("Введи название и ответственного.");
          const r2 = await appContext.api("/tasks/catalogue/flow", { title, description: "", managerId, projectId: f.elements.projectId?.value || null });
          cat.flows.push({ id: r2.id, title, manager_id: managerId, project_id: f.elements.projectId?.value || null });
          return { id: r2.id, title };
        } });
        appContext.$("openNewTask").onclick = open;
        appContext.$("closeNewTask").onclick = () => {
          if (draft?.dirty() && !confirm("Отменить создание и удалить черновик задачи?")) return;
          draft?.clear();
          void reload();
        };
        if (f.elements.templateId) f.elements.templateId.onchange = () => {
          const t = cat.templates.find((x) => x.id === f.elements.templateId.value);
          if (!t) return;
          for (const [k, v] of Object.entries({ title: t.title, description: t.description, priority: t.priority, assigneeId: t.assignee_id, projectId: project?.id || t.project_id, flowId: kind === "flow" ? id : t.flow_id, checklist: t.checklist.join("\n") })) if (f.elements[k]) f.elements[k].value = v || "";
          f.elements.projectId?.dispatchEvent(new Event("change", { bubbles: true }));
          f.elements.flowId?.dispatchEvent(new Event("change", { bubbles: true }));
          refreshChecklist?.();
          const note = f.elements.description?.closest("details");
          if (note) note.open = !!t.description;
          const checks = f.querySelector("details:has(> .cl-check-editor)");
          if (checks && t.checklist?.length) checks.open = true;
          const links = f.querySelector(".task-links-fields");
          if (links && (f.elements.projectId.value || f.elements.flowId.value)) links.open = true;
          f.elements.assigneeId.dispatchEvent(new Event("change", { bubbles: true }));
        };
        draft = bindTaskDraft(f, filterKey, refreshChecklist, appContext.$("openNewTask"));
        createAttempt = draft.attempt;
        appContext.attachForm("newTask", async (v) => {
          if (!v.assigneeId && !v.flowId) {
            f.elements.assigneeId.focus();
            throw Error("Выбери исполнителя задачи.");
          }
          const payload = { ...v, requireApproval: !!f.elements.requireApproval?.checked, members: selectedTaskMembers(f), checklist: appContext.checkLines(v.checklist) }, key = JSON.stringify(payload);
          if (createAttempt?.key !== key) {
            if (createAttempt && !confirm("Предыдущая отправка не подтверждена. Проверь список задач: изменённая заявка получит новый номер. Продолжить?")) return;
            createAttempt = { key, nonce: crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("") };
          }
          draft.remember(createAttempt);
          let created;
          f.inert = true;
          try {
            created = await appContext.api("/tasks", { ...payload, requestNonce: createAttempt.nonce });
          } finally {
            f.inert = false;
          }
          draft.clear();
          createAttempt = null;
          if (created?.id) location.hash = "tasks/" + created.id;
          else await reload();
        });
        if (editing?.newTask) open();
        if (editing?.useTemplate && f.elements.templateId) {
          f.elements.templateId.value = editing.useTemplate;
          f.elements.templateId.onchange();
          open();
        }
      }
    } else {
      if (catalogKind === "template") bindSchedules(appContext, { ...cat, createTask: data.canSchedule ?? data.canCreate }, todayTask(), () => reload(tab, null, null));
      if (appContext.$("newCatalog")) appContext.$("newCatalog").onclick = () => reload(tab, {}, null);
      if (appContext.$("cancelTaskCatalog")) appContext.$("cancelTaskCatalog").onclick = () => reload(tab, null, null);
      if (appContext.$("stageRows")) {
        const rows = appContext.$("stageRows");
        rows.onclick = (e) => {
          const row = e.target.closest(".stage-edit");
          if (!row) return;
          if (e.target.matches("[data-stage-remove]")) row.remove();
          if (e.target.matches("[data-stage-up]") && row.previousElementSibling) rows.insertBefore(row, row.previousElementSibling);
          if (e.target.matches("[data-stage-down]") && row.nextElementSibling) rows.insertBefore(row.nextElementSibling, row);
        };
        appContext.$("addStage").onclick = () => {
          if (rows.children.length < 16) rows.insertAdjacentHTML("beforeend", stageEditorRow({ id: crypto.randomUUID(), title: "Новая стадия", status: "В работе", color: "#419bd2" }));
        };
      }
      if (appContext.$("taskCatalogForm") && r?.id && !r.canEdit) {
        appContext.$("taskCatalogForm").elements.title.readOnly = true;
        appContext.$("taskCatalogForm").elements.description.readOnly = true;
      }
      bindChecklistEditor(appContext.$("taskCatalogForm"));
      bindProjectFlows(appContext.$("taskCatalogForm"), cat);
      appContext.attachForm("taskCatalogForm", async (v) => {
        const stages2 = appContext.$("stageRows") ? [...appContext.$("stageRows").children].map((el) => ({ id: el.dataset.stageId, color: el.querySelector("input[type=color]").value, title: el.querySelector("input:not([type=color])").value, status: el.querySelector("select").value })) : void 0;
        await appContext.api("/tasks/catalogue/" + catalogKind, { ...v, id: r?.id, stages: stages2, members: catalogKind === "project" && appContext.$("taskCatalogForm").querySelector(".task-members-editor") ? appContext.picked(appContext.$("taskCatalogForm"), "member") : void 0, checklist: appContext.checkLines(v.checklist) });
        await reload(tab, null, null);
      });
      appContext.root.querySelectorAll("[data-catalog-open]").forEach((b) => b.onclick = () => {
        location.hash = catalogKind + "/" + b.dataset.catalogOpen;
      });
      appContext.root.querySelectorAll("[data-template-use]").forEach((b) => b.onclick = () => reload("list", { useTemplate: b.dataset.templateUse }, null));
      appContext.root.querySelectorAll("[data-catalog-edit]").forEach((b) => b.onclick = () => reload(tab, items.find((x) => x.id === b.dataset.catalogEdit), null));
      appContext.root.querySelectorAll("[data-catalog-archive]").forEach((b) => b.onclick = appContext.run(b, async () => {
        if (!confirm("Скрыть из каталога? Связанные задачи сохранятся.")) return;
        const t = items.find((x) => x.id === b.dataset.catalogArchive);
        await appContext.api("/tasks/catalogue/" + catalogKind, { ...t, managerId: t.manager_id, assigneeId: t.assignee_id, projectId: t.project_id, flowId: t.flow_id, active: false });
        await reload(tab, null, null);
      }));
    }
  }
  const todayTask = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Vladivostok" }).format(/* @__PURE__ */ new Date());
  const formatTaskDate = (value) => {
    const d = /* @__PURE__ */ new Date(value + "T00:00:00Z");
    return Number.isFinite(+d) ? new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d) : value;
  };
  let openTaskPlanning = null;
  function taskAvatar(taskId, person) {
    const name = String(person?.name || "Сотрудник"), initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "С";
    const photo = person?.avatarVersion ? `<img src="/api/tasks/${encodeURIComponent(taskId)}/people/${encodeURIComponent(person.id)}/avatar?v=${encodeURIComponent(person.avatarVersion)}" alt="" loading="lazy">` : "";
    return `<span class="discussion-avatar" aria-hidden="true"><span>${appContext.esc(initials)}</span>${photo}</span>`;
  }
  async function taskView(ticket, id) {
    const [detail, data, cat] = await Promise.all([appContext.api("/tasks/" + id), appContext.api("/tasks"), appContext.api("/tasks/catalogue")]);
    if (ticket !== appContext.viewNo) return;
    const { task: t, comments, canWrite, canCancel, canEdit, checklist, files } = detail, names = new Map(data.staff.map((x) => [x.id, x.name])), staff = new Map(data.staff.map((x) => [x.id, x]));
    const progress = checklist.length ? Math.round(100 * checklist.filter((x) => x.done).length / checklist.length) : 0;
    const taskProject = cat.projects.find((p2) => p2.id === t.projectId), taskFlow = cat.flows.find((f2) => f2.id === t.flowId), detailStages = appContext.stagesFor(taskProject), currentStage = appContext.stageOf(t, detailStages), currentStageIndex = detailStages.findIndex((s2) => s2.id === currentStage?.id);
    const stagePath = detailStages.filter((s2) => s2.status !== "Отменена").map((s2) => {
      const index = detailStages.indexOf(s2), state = s2.id === currentStage?.id ? "current" : index < currentStageIndex || t.status === "Готово" ? "past" : "future";
      return `<li class="task-stage-${state}"><i style="--stage:${appContext.esc(s2.color)}"></i><span>${appContext.esc(s2.title)}</span></li>`;
    }).join("");
    appContext.layout(`<div class="section-links task-detail-tools"><a class="btn" href="#${t.projectId ? "project/" + appContext.esc(t.projectId) : t.flowId ? "flow/" + appContext.esc(t.flowId) : "tasks"}">← ${t.projectId ? "К проекту" : t.flowId ? "К потоку" : "К задачам"}</a><button id="jumpDiscussion" type="button">Обсуждение <span>${comments.length || ""}</span></button>${detail.canDelete || detail.canCopy || cat.create?.template ? `<details class="compact-actions"><summary>Действия</summary><div>${detail.canCopy ? '<button type="button" id="copyTask">Копировать задачу</button>' : ""}${cat.create?.template ? '<button type="button" id="taskAsTemplate">Сохранить как шаблон</button>' : ""}${detail.canDelete ? '<button type="button" class="danger" id="deleteTask">Удалить задачу</button>' : ""}</div></details>` : ""}</div><header class="task-detail-title"><div class="task-detail-breadcrumbs">${taskProject ? `<span>${appContext.esc(taskProject.title)}</span>` : ""}${taskFlow ? `<span>${appContext.esc(taskFlow.title)}</span>` : ""}</div>${appContext.pageTitle(t.title, "")}</header><div class="task-mobile-switch" role="group" aria-label="Вид задачи"><button type="button" data-task-pane="main" aria-pressed="true">Задача</button><button type="button" data-task-pane="discussion" aria-pressed="false">Обсуждение${comments.length ? ` · ${comments.length}` : ""}</button></div><div class="task-detail-workspace" data-pane="main"><div class="task-detail-main"><section class="panel section task-detail-summary"><div class="task-primary-context"><span class="task-card-status" data-status="${appContext.esc(t.status)}">${appContext.esc(t.status)}</span><span class="task-detail-due ${isLate(t, todayTask()) ? "task-late" : ""}"><small>Срок</small><strong>${t.due ? appContext.esc(formatTaskDate(t.due)) : "Не задан"}</strong></span><span class="task-assignee">${taskAvatar(id, { id: t.assigneeId, name: names.get(t.assigneeId) || "Сотрудник", avatarVersion: staff.get(t.assigneeId)?.avatarVersion })}<span>Исполнитель<strong>${appContext.esc(names.get(t.assigneeId) || "—")}</strong></span></span><span class="priority-pill p${appContext.priorities.indexOf(t.priority)}">${appContext.esc(t.priority)}</span></div>${stagePath ? `<ol class="task-stage-path" aria-label="Путь задачи по стадиям">${stagePath}</ol>` : ""}<div class="task-description"><span class="task-detail-kicker">Работа</span><h2>Описание и ожидаемый результат</h2><p class="content-text">${appContext.esc(t.description || "Описание не добавлено. Уточни детали в обсуждении или измени задачу.")}</p></div><div class="task-secondary-details"><details class="task-people"><summary>Участники и история</summary><p>Постановщик: ${appContext.esc(names.get(t.creatorId) || t.creatorId)} · Исполнитель: ${appContext.esc(names.get(t.assigneeId) || t.assigneeId)}</p>${(t.members || []).map((m) => `<p>${m.kind === "observer" ? "Наблюдатель" : "Соисполнитель"}: ${appContext.esc(names.get(m.id) || m.name || m.id)}</p>`).join("")}<p>Начало: ${appContext.esc(t.started ? new Date(t.started).toLocaleString("ru-RU") : "—")} · Завершение: ${appContext.esc(t.finished ? new Date(t.finished).toLocaleString("ru-RU") : "—")}</p></details>${canEdit ? `<details class="task-edit-disclosure"><summary>Изменить задачу</summary><form id="editTask" class="task-edit-form">${taskFields(cat, data, t, true, false)}<div class="task-editor-submit"><button type="submit" class="primary">Сохранить изменения</button></div></form></details>` : ""}</div></section><section class="panel section task-execution"><div class="task-section-heading"><span class="task-detail-kicker">Результат работы</span><h2>${t.status === "На проверке" ? "Проверка результата" : t.status === "Готово" ? "Работа завершена" : "Что сделано"}</h2><p>${t.requireApproval ? "Зафиксируй итог и отправь его постановщику на проверку." : "Зафиксируй результат и актуальную стадию."}</p></div>${detail.canStage || detail.canResult || detail.canCancel ? `<form id="changeTask"><div class="task-execution-grid"><label class="lab">Текущая стадия<select name="stageId" ${detail.canStage || detail.canCancel ? "" : "disabled"}>${appContext.options(detailStages.filter((a2) => a2.id === t.stageId || (a2.status === "Отменена" ? canCancel : detail.canStage) && allowedStage(t, a2, detail.planning?.canApprove ?? (appContext.user.owner || appContext.user.id === t.creatorId))).map((x) => [x.id, x.title]), currentStage?.id)}</select></label><label class="lab task-result-field">Результат<textarea name="result" rows="3" maxlength="3000" placeholder="Что именно сделано? Добавь ссылку, количество или итог." ${detail.canResult && !(t.requireApproval && t.status === "Готово") ? "" : "disabled"}>${appContext.esc(t.result)}</textarea></label></div><div class="task-execution-actions">${t.requireApproval && detail.canStage && t.status !== "Готово" && t.status !== "Отменена" ? `<div class="row task-quick-actions">${t.status === "На проверке" ? `${detail.planning?.canApprove ? '<button type="button" class="primary" data-task-quick="Готово">Принять результат</button>' : ""}<button type="button" data-task-quick="В работе">Вернуть в работу</button>` : '<button type="button" class="primary" data-task-quick="На проверке">Отправить на проверку</button>'}</div>` : ""}<button type="submit" ${t.requireApproval ? "" : 'class="primary"'}>Сохранить результат и стадию</button></div></form>` : `<p class="task-readonly-result content-text">${appContext.esc(t.result || "Результат не добавлен.")}</p>`}</section><section class="panel section task-detail-checklist"><div class="task-checklist-heading"><div><span class="task-detail-kicker">Шаги работы</span><h2>Чек-лист</h2></div>${checklist.length ? `<span class="task-checklist-count">${checklist.filter((x) => x.done).length} из ${checklist.length}</span>` : ""}</div>${checklist.length ? `<progress class="task-progress" max="100" value="${progress}" aria-label="Выполнение чек-листа"></progress>` : '<p class="task-checklist-empty">Можно закрыть задачу целиком или добавить шаги, если работа состоит из нескольких частей.</p>'}<div class="task-checklist-items">${checklist.map((x) => `<div class="task-check"><label><input type="checkbox" data-check="${appContext.esc(x.id)}" ${x.done ? "checked" : ""} ${detail.canCheckToggle ? "" : "disabled"}><span>${appContext.esc(x.title)}</span></label>${detail.canCheckRemove ? `<button type="button" data-remove-check="${appContext.esc(x.id)}" aria-label="Удалить пункт">×</button>` : ""}</div>`).join("")}</div>${detail.canCheckAdd ? `<details class="task-add-check"><summary>＋ Добавить пункт</summary><form id="addCheck"><input name="add" aria-label="Новый пункт" required maxlength="250" placeholder="Что сделать?"><button type="submit">Добавить</button></form></details>` : ""}</section><div class="task-secondary-panels"><details class="panel section task-detail-files" ${files.length ? "open" : ""}><summary><span>Файлы задачи</span><small>${files.length}</small></summary><div class="task-detail-files-body">${files.map((f2) => `<a class="item-card" href="/api/tasks/${appContext.esc(id)}/files/${appContext.esc(f2.id)}" download>${appContext.esc(f2.filename)} · ${Math.ceil(f2.bytes / 1024)} КБ</a>`).join("") || '<p class="muted">Нет вложений.</p>'}${detail.canAttach ? `<form id="attachTask">${appContext.field("Файл до 50 МиБ", 'type="file" name="file" required accept=".pdf,.docx,.xlsx,.png,.jpg,.jpeg,.webp,.zip"')}<button type="submit">Прикрепить</button></form>` : ""}</div></details>${detail.planning ? `<details class="panel section task-detail-planning" ${detail.planning?.related?.length || openTaskPlanning === id ? "open" : ""}><summary><span>Связи, подзадачи и история</span><small>${detail.planning.related?.length || ""}</small></summary><div class="task-detail-planning-body">${planningPanel(appContext, detail, data)}</div></details>` : ""}</div></div><section class="panel section task-discussion" id="taskDiscussion"><div class="row between discussion-heading"><div><span class="task-detail-kicker">Рабочий диалог</span><h2>Обсуждение</h2></div><button type="button" id="discussionRefresh" aria-label="Обновить обсуждение">↻ <span>Обновить</span></button></div><button type="button" id="discussionOlder" ${detail.before ? "" : "hidden"}>Ранние сообщения</button><div class="chatlog discussion-log" id="discussionLog" role="log" aria-label="Обсуждение задачи"></div>${detail.canComment ? `<form id="commentTask" class="chat-form discussion-compose"><div id="discussionReply" class="chat-pin" hidden></div><textarea name="text" aria-label="Сообщение" aria-keyshortcuts="Enter" enterkeyhint="send" rows="2" maxlength="1800" placeholder="Написать по задаче… @ — упомянуть человека"></textarea><div class="discussion-compose-meta"><span>Enter — отправить · Shift+Enter — новая строка</span><span>На телефоне: свайп вправо — ответить</span></div><div class="row between discussion-actions">${detail.canAttach ? '<label class="discussion-file">Прикрепить файл<input type="file" name="file" aria-label="Прикрепить файл" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.docx,.zip,.gif,.mp4,.webm,.mov,.mp3,.ogg,.wav,.m4a"></label>' : ""}<button type="submit" class="primary">Отправить</button></div><p class="muted" id="discussionFileName"></p></form>` : '<p class="muted discussion-readonly">Комментарии недоступны. Обратись к администратору за правом «Комментарии».</p>'}<p class="muted" id="discussionStatus" role="status"></p></section></div>`);
    const planningBox = appContext.root.querySelector(".task-detail-planning");
    if (planningBox) planningBox.ontoggle = () => {
      if (planningBox.isConnected) openTaskPlanning = planningBox.open ? id : null;
    };
    bindPlanning(appContext, detail);
    appContext.root.querySelectorAll("[data-task-quick]").forEach((b) => b.onclick = appContext.run(b, async () => {
      const status = b.dataset.taskQuick, stage = appContext.stagesFor(cat.projects.find((p) => p.id === t.projectId)).find((x) => x.status === status);
      await appContext.api("/tasks/" + id, { status, stageId: stage?.id, version: t.version, ...status === "На проверке" && detail.canResult ? { result: appContext.$("changeTask").elements.result.value } : {} });
      await appContext.view();
    }));
    if (appContext.$("deleteTask")) appContext.$("deleteTask").onclick = appContext.run(appContext.$("deleteTask"), async () => {
      if (!confirm("Удалить задачу из рабочих списков?")) return;
      await appContext.api("/tasks/" + id + "/delete", { version: t.version });
      location.hash = "tasks";
    });
    if (appContext.$("copyTask")) appContext.$("copyTask").onclick = appContext.run(appContext.$("copyTask"), async () => {
      const copy = await appContext.api("/tasks/" + id + "/copy", {});
      location.hash = "tasks/" + copy.id;
    });
    if (appContext.$("taskAsTemplate")) appContext.$("taskAsTemplate").onclick = appContext.run(appContext.$("taskAsTemplate"), async () => {
      const title = prompt("Название шаблона", t.title);
      if (!title?.trim()) return;
      await appContext.api("/tasks/catalogue/template", { title, description: t.description, priority: t.priority, assigneeId: t.assigneeId, projectId: t.projectId, flowId: t.flowId, checklist: checklist.map((x) => x.title) });
      location.hash = "tasks";
      appContext.tasksTab = "template";
      appContext.taskContainer = null;
    });
    const eform = appContext.$("editTask");
    if (eform) {
      for (const [key, allowed] of Object.entries(detail.fields || {})) {
        if (key === "members") eform.querySelectorAll("[data-picker-id]").forEach((x) => x.disabled = !allowed);
        else if (eform.elements[key]) eform.elements[key].disabled = !allowed;
      }
    }
    bindProjectFlows(eform, cat);
    appContext.attachForm("changeTask", async (v) => {
      v.status = appContext.stagesFor(cat.projects.find((p) => p.id === t.projectId)).find((x) => x.id === v.stageId)?.status || t.status;
      await appContext.api("/tasks/" + id, { ...v, version: t.version });
      if (v.status === "Готово") appContext.haptic([16, 35, 16]);
      await appContext.view();
    });
    appContext.attachForm("editTask", async (v) => {
      await appContext.api("/tasks/" + id, { status: t.status, result: t.result, version: t.version, meta: { title: t.title, description: t.description, assigneeId: t.assigneeId, priority: t.priority, due: t.due, projectId: t.projectId, flowId: t.flowId, ...v, ...detail.fields.members ? { members: selectedTaskMembers(eform) } : {} } });
      await appContext.view();
    });
    const workspace = appContext.root.querySelector(".task-detail-workspace"), panes = appContext.root.querySelectorAll("[data-task-pane]");
    const showPane = (p) => {
      workspace.dataset.pane = p;
      panes.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.taskPane === p)));
    };
    panes.forEach((b) => b.onclick = () => showPane(b.dataset.taskPane));
    appContext.$("jumpDiscussion").onclick = () => {
      showPane("discussion");
      appContext.$("taskDiscussion").scrollIntoView({ block: "start", behavior: appContext.motionEnabled ? "smooth" : "instant" });
    };
    void bindDiscussion(ticket, id, comments, names, detail.before);
    appContext.attachForm("addCheck", async (v) => {
      await appContext.api("/tasks/" + id + "/checklist", v);
      await appContext.view();
    });
    appContext.attachForm("attachTask", async (v) => {
      await appContext.api("/tasks/" + id + "/files", await appContext.uploadFile(v.file, "task"));
      await appContext.view();
    });
    appContext.root.querySelectorAll("[data-check]").forEach((b) => b.onchange = async () => {
      const v = b.checked;
      b.disabled = true;
      try {
        await appContext.api("/tasks/" + id + "/checklist", { id: b.dataset.check, done: v });
        appContext.haptic(10);
        await appContext.view();
      } catch (e) {
        b.checked = !v;
        b.disabled = false;
        appContext.error(e);
      }
    });
    appContext.root.querySelectorAll("[data-remove-check]").forEach((b) => b.onclick = appContext.run(b, async () => {
      await appContext.api("/tasks/" + id + "/checklist", { id: b.dataset.removeCheck, remove: true });
      await appContext.view();
    }));
  }
  async function bindDiscussion(ticket, id, initial, names, initialBefore) {
    const log = appContext.$("discussionLog"), form = appContext.$("commentTask"), status = appContext.$("discussionStatus"), refresh = appContext.$("discussionRefresh"), older = appContext.$("discussionOlder");
    if (!log) return;
    let messages = [], people = [], cursor = initialBefore, historyLoaded = false, reply = null, nonce = null, uploaded = null, busy = false, closed = false;
    const mentions = form ? appContext.wireMentions(form.elements.text, () => people.filter((p) => p.id !== appContext.user.id)) : null;
    const draw = (rows, force = false) => {
      if (!force && JSON.stringify(rows) === JSON.stringify(messages)) return;
      const stick = force || log.scrollHeight - log.clientHeight - log.scrollTop < 80, old = log.scrollTop;
      messages = rows;
      log.innerHTML = rows.map((c) => {
        const authorName = c.authorName || names.get(c.authorId) || "Сотрудник", person = people.find((p) => p.id === c.authorId), created = new Date(c.created);
        return `<article class="discussion-message ${c.authorId === appContext.user.id ? "mine" : ""}" data-discussion-id="${appContext.esc(c.id)}">${taskAvatar(id, { id: c.authorId, name: authorName, avatarVersion: c.avatarVersion ?? person?.avatarVersion })}<div class="discussion-message-body"><div class="discussion-message-head"><strong>${appContext.esc(authorName)}</strong><time datetime="${appContext.esc(c.created)}">${appContext.esc(created.toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}</time></div>${c.replyId ? `<blockquote>${appContext.mentionHtml(c.replyText || "Вложение", appContext.esc)}</blockquote>` : ""}<div class="content-text">${appContext.mentionHtml(c.text, appContext.esc)}</div>${c.file_name ? appContext.chatMedia(c, "/api/tasks/" + id + "/discussion/" + c.id + "/file") : ""}<div class="discussion-message-actions">${form ? '<button type="button" data-discussion-action="reply">Ответить</button>' : ""}<button type="button" data-discussion-action="copy">Копировать</button></div></div></article>`;
      }).join("") || '<p class="muted discussion-empty">Пока нет сообщений. Начните обсуждение задачи.</p>';
      log.querySelectorAll(".discussion-avatar img").forEach((img) => img.onerror = () => img.remove());
      if (stick) log.scrollTop = log.scrollHeight;
      else log.scrollTop = old;
    };
    draw(initial, true);
    const clear = () => {
      reply = null;
      if (form) {
        appContext.$("discussionReply").hidden = true;
        nonce = null;
      }
    };
    const startReply = (item) => {
      if (!form || form.hidden) return;
      reply = item.id;
      nonce = null;
      const line = appContext.$("discussionReply");
      line.hidden = false;
      line.innerHTML = `<span>Ответ: ${appContext.esc(appContext.plainMentions(item.text || item.file_name || "").slice(0, 140))}</span><button type="button" aria-label="Отменить ответ">×</button>`;
      line.querySelector("button").onclick = clear;
      form.elements.text.focus({ preventScroll: true });
    };
    log.onclick = async (e) => {
      const action = e.target.closest("[data-discussion-action]")?.dataset.discussionAction, item = messages.find((m) => m.id === e.target.closest("[data-discussion-id]")?.dataset.discussionId);
      if (!item || !action) return;
      if (action === "copy") {
        try {
          await appContext.copyMessage(item.text, item.file_name);
        } catch (e2) {
          appContext.error(e2);
        }
        return;
      }
      startReply(item);
    };
    let swipe = null;
    const resetSwipe = () => {
      if (!swipe) return;
      swipe.element.classList.remove("is-swiping", "swipe-ready");
      swipe.element.style.removeProperty("--discussion-swipe");
      swipe = null;
    };
    log.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch" || e.button !== 0 || !form || form.hidden || e.target.closest("button,a,input,textarea,select")) return;
      const element = e.target.closest("[data-discussion-id]"), item = messages.find((m) => m.id === element?.dataset.discussionId);
      if (!element || !item) return;
      resetSwipe();
      swipe = { pointerId: e.pointerId, element, item, x: e.clientX, y: e.clientY, dx: 0, horizontal: false };
    });
    log.addEventListener("pointermove", (e) => {
      const g = swipe;
      if (!g || g.pointerId !== e.pointerId) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.horizontal) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
          resetSwipe();
          return;
        }
        if (dx <= 10 || dx < Math.abs(dy) * 1.2) return;
        g.horizontal = true;
        g.element.classList.add("is-swiping");
        g.element.setPointerCapture?.(e.pointerId);
      }
      g.dx = Math.max(0, dx);
      g.element.style.setProperty("--discussion-swipe", Math.min(88, g.dx) + "px");
      g.element.classList.toggle("swipe-ready", g.dx >= 64);
      if (e.cancelable) e.preventDefault();
    });
    const finishSwipe = (e) => {
      const g = swipe;
      if (!g || g.pointerId !== e.pointerId) return;
      const accepted = e.type === "pointerup" && g.horizontal && g.dx >= 64, item = g.item;
      resetSwipe();
      if (accepted) {
        appContext.haptic(10);
        startReply(item);
      }
    };
    log.addEventListener("pointerup", finishSwipe);
    log.addEventListener("pointercancel", finishSwipe);
    async function latest(force = false) {
      if (busy || closed || ticket !== appContext.viewNo || !force && document.hidden) return;
      busy = true;
      try {
        const d = await appContext.api("/tasks/" + id + "/discussion");
        if (closed || ticket !== appContext.viewNo) return;
        people = d.people;
        const rows = historyLoaded && d.comments.length ? messages.filter((m) => m.created < d.comments[0].created || m.created === d.comments[0].created && m.id < d.comments[0].id).concat(d.comments) : d.comments;
        if (!historyLoaded) {
          cursor = d.before;
          older.hidden = !cursor;
        }
        if (!d.canReadFile) {
          for (const m of rows) {
            m.file_name = null;
            m.file_mime = null;
          }
        }
        draw(rows);
        if (form) {
          form.hidden = !d.canComment;
          const file = form.elements.file;
          if (file) file.disabled = !d.canAttach;
        }
        status.textContent = "";
      } catch (e) {
        if (!closed && ticket === appContext.viewNo) {
          status.textContent = e.message;
          if (/недоступ|не найдена|разрешен/i.test(e.message)) {
            draw([], true);
            if (form) form.hidden = true;
          }
        }
      } finally {
        busy = false;
      }
    }
    refresh.onclick = () => latest(true);
    older.onclick = appContext.run(older, async () => {
      if (!cursor || busy) return;
      busy = true;
      try {
        const d = await appContext.api("/tasks/" + id + "/discussion?before=" + encodeURIComponent(cursor));
        if (closed || ticket !== appContext.viewNo) return;
        const height = log.scrollHeight, top = log.scrollTop;
        historyLoaded = true;
        cursor = d.before;
        older.hidden = !cursor;
        draw(d.comments.concat(messages));
        log.scrollTop = top + log.scrollHeight - height;
      } catch (e) {
        status.textContent = e.message;
      } finally {
        busy = false;
      }
    });
    if (form) {
      const file = form.elements.file, textInput = form.elements.text;
      textInput.addEventListener("keydown", (e) => {
        const menu = form.querySelector(".mention-menu");
        if (e.key !== "Enter" || e.shiftKey || e.defaultPrevented || e.isComposing || e.keyCode === 229 || menu && !menu.hidden) return;
        e.preventDefault();
        if (!form.querySelector("[type=submit]").disabled) form.requestSubmit();
      });
      form.oninput = (e) => {
        nonce = null;
        if (e.target === textInput) {
          textInput.style.height = "auto";
          textInput.style.height = Math.min(140, Math.max(52, textInput.scrollHeight)) + "px";
        }
      };
      if (file) file.onchange = () => {
        uploaded = null;
        nonce = null;
        appContext.$("discussionFileName").textContent = file.files[0]?.name || "";
      };
      form.onsubmit = appContext.run(form.querySelector("[type=submit]"), async () => {
        try {
          const text = mentions.encode();
          if (!text.trim() && !file?.files[0]) throw Error("Добавь сообщение или вложение.");
          if (file?.files[0] && !uploaded) uploaded = await appContext.uploadFile(file.files[0], "task");
          nonce ??= crypto.randomUUID();
          await appContext.api("/tasks/" + id + "/comments", { text, replyId: reply, nonce, ...uploaded });
          form.reset();
          mentions.reset();
          textInput.style.height = "";
          clear();
          uploaded = null;
          nonce = null;
          appContext.$("discussionFileName").textContent = "";
          await latest(true);
          log.scrollTop = log.scrollHeight;
        } catch (e) {
          status.textContent = e.message;
        }
      });
    }
    const watcher = watchRefresh(()=>latest(true),{interval:refreshIntervals.discussion,alive:()=>!closed&&ticket===appContext.viewNo,acceptPush:k=>k==='task'});
    appContext.disconnectChat = () => {closed=true;watcher.dispose();};
    await latest(true);
  }
  return { clearTaskState() {
    taskFilters.clear();
    taskViewStores.clear();
    clearTaskPreferences();
  }, taskMemberEditor, selectedTaskMembers, taskFields, stagesEditor, stageEditorRow, tasksView, todayTask, taskView, bindDiscussion };
}
export {
  createTasksViews
};
