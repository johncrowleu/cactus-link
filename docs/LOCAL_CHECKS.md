# Проверки V24 TEST

Порядок локальной проверки с синтетическими данными:

1. `npm ci`, `npm test`, `npm run build:check`.
2. `npm run dev` (с релиза 26.11.06 сама создаёт локальную базу, проверяет seed и использует `wrangler.local.jsonc`; браузер открывать после Ready).
3. `node tools/local-e2e.mjs --http` для HTTP API, проверки WebSocket и отзыва прав на групповой чат. Изолированная D1 создаётся локально, облачный аккаунт в тест не входит.
4. `node tools/local-e2e.mjs` для браузерного сценария. При установленном Headless Shell путь можно указать через `CACTUS_CHROMIUM`. Если обычный запуск Chromium ограничен окружением, `CACTUS_CHROMIUM_SINGLE_PROCESS=on` использует отдельный процесс для каждого тестового пользователя. Playwright требует доступный для записи каталог `TMPDIR`.
5. Нагрузочный тест использует чистое локальное состояние Wrangler из `CACTUS_LOCAL_STATE`; используйте то же состояние в командах Wrangler через `--persist-to`. `node tools/load-local.mjs` не работает с удалённым Worker или рабочей БД.
6. Проверка исходных форм запускается с `CACTUS_E2E_DOCUMENTS=on`, когда шесть проверенных учебных шаблонов и шрифт загружены только в локальную D1. Исходные книги, шаблоны и отчёты с персональными данными остаются вне каталога Assets.

Фактические результаты и отдельные условия приёмки записаны в `PORT_STATUS.md` и `docs/ACCEPTANCE.md`.

Дополнительно `node --test tests/launch-readiness.test.mjs tests/launch-http.test.mjs` проверяет настройку конфигурации и реальный HTTP к Worker/SQLite без Cloudflare.
