# CACTUS LINK 26.12.67 ASTRA

Исходник — приложенный 123.zip с версией 26.12.66. Установка и обновление выполняются существующими сценариями Cloudflare TEST. Схема D1 остаётся версии 58. Сборка содержит готовые браузерные JS и CSS.

## Должности и доступ

В карточке сотрудника с привязанной должностью администратор видит источник каждого права. Можно наследовать настройку, разрешить или запретить лично. Изменение одного действия в задачах позволяет остальным действиям следовать за должностью. Сохраняются персональные области доступа и сброс к должности. Для новых настроек каталога сервер учитывает запреты модулей при построении пользователя. Смена прав использует существующие журналирование и отзыв авторизации. Настройки старых профилей читаются без пакетной перезаписи базы.

## Тесты сотрудников

В разделе «Тесты» открой «Управление тестами» и нажми «Редактировать». У вопросов есть кнопки «Выше» и «Ниже». Настраиваются обязательность, порог результата в процентах и 1–10 попыток. Для старого назначения действует одна попытка. Порог и число попыток берутся из снимка назначения. Новая попытка сохраняет предыдущие ответы и оценку, а проверка версии защищает от двойного отправления. Руководителю доступны ответы по каждой завершённой попытке.

В редакторе можно добавить или заменить вопросы из XLSX, CSV и JSON, проверить их и сохранить тест. Повторный импорт точных дубликатов пропускается. Для ошибок в структуре вопросов показывается исходный текст для исправления, для некорректных строк таблицы указываются номера. XLSX проверяется перед распаковкой. Лимиты — 100 вопросов, файл до 2 МБ, распакованный XLSX до 32 МБ. Используется первый лист. Готовый CSV-шаблон скачивается в редакторе. Специальный корпоративный формат пока не предоставлен.

## Интерфейс и звуки

Исправлена сетка подписей фильтров и добавлены адаптивные элементы управления вопросами и доступом. Сигналы входящего и исходящего сообщений, назначения и изменения задачи, уведомления, сохранения, ошибки, предупреждения и напоминания отличаются. Предпрослушивание и громкость находятся в настройках уведомлений. Уровень хранится по сотруднику на устройстве. Web Audio использует плавную огибающую. Автовоспроизведение зависит от взаимодействия пользователя с браузером.

## Проверки

- npm ci, сборка оптимизированного браузерного входа и Wrangler deploy --dry-run. Публикация в Cloudflare не выполнялась. Wrangler сообщает предупреждение о декларации экспорта ChatChannel.
- Проверены схема SQLite и staging-импорт. 21 целевой тест прав, курсов и тестирования прошёл.
- Node: 543 успешно, 14 неуспешно. В исходнике 26.12.66 при тех же зависимостях: 519 успешно, 37 неуспешно. В обеих версиях отдельный файл cloudflare-only-recovery.test.mjs превысил 60 секунд и в эти числа не включён.
- Chromium, настольная ширина 1450 px и мобильная 390 px. На синтетических учётных записях проверены пункты навигации владельца, администратора, директора, руководителя склада и сотрудника. Автоматические измерения касаются горизонтального переполнения и геометрии фильтров. Формы проверены под темами night, mint, ocean, dusk и glass.
- В браузере проверены реальные файлы XLSX, CSV и JSON, исправление ошибочной строки, повторная загрузка, порядок вопросов, сохранение, а также отдельная книга со 100 вопросами и несколькими правильными ответами. Для девяти сигналов проверены генерация аудиобуфера, уровень пика и затухание. Это не прослушивание на телефоне.
- Ограничения стенда: локальный HTTP Worker использует SQLite и не эмулирует Durable Objects. В браузерном прогоне канал обновления ревизий возвращал 503. Публикация, реальный iPhone, Windows-установщик и облачные push не проверены. Отдельного слоя сезонных тем в исходном архиве нет. Сплошная ручная приёмка всех операций и проверка безопасности всей системы не проводились.

## Оставшиеся неуспешные проверки

- cactus-play.test.mjs — Worker admits the exact cactus-play route before dispatch
- cloudflare-only-recovery.test.mjs — тайм-аут 60 секунд
- home.test.mjs — Home vacation summaries expose only own leave, owner queue and date, not personal data from other accounts
- hr-workflow.test.mjs — HR catalogue has nine ready forms and complete vacation document cycle with PDF scan, routing, comments, notifications and archive
- operations.test.mjs — V24 bootstrap enforces per-employee HR scope, owner-only approval, and revocation; vacation transfer is applied only by owner and preserves the previous record; employee enrollment, one-time reset, role management and session revocation; Calendar preserves marks and monthly salary components, with scoped deputy access and locked edits; Personal fields survive storage and can only be read by owner or the employee; Address mode uses department IDs, separate physical cells, address-aware extra items and final fact
- performance.test.mjs — Compact bootstrap preserves identity, loads only personal essentials and reduces response and SQL work; Cloud startup failures in optional blocks never block authenticated cabinet or fabricate counts; auth remains fail-closed
- update-eight.test.mjs — Accountable: manager own ledger, accountant sees all permitted, employee denied, reversal keeps history
- update-four.test.mjs — Administrator sees and manages employees, may reset passwords but not grant administrator or change original owner
- workspace-plus.test.mjs — Motivation import and salary commit are owner-only, preview leaves history, closed month commits to employee salary and FOT scoped report

## Изменённые и новые файлы

- 00_READ_FIRST_RU.txt
- 00_UPDATE_AND_RUN.bat
- PORT_STATUS.md
- docs/RPC_COVERAGE.md
- package-lock.json
- package.json
- public/app-fast.mjs
- public/app.mjs
- public/cactus-bundle.css
- public/cactus-workflow-66.css
- public/index.html
- public/network-test.html
- public/play-engine/bot-worker.mjs
- public/play-engine/bot.mjs
- public/play-engine/play-engine.mjs
- public/preview.html
- public/quiz-import.mjs
- public/sound-cues.mjs
- public/sw.js
- public/views/administration.mjs
- public/views/ai-chat.mjs
- public/views/cactus-play.mjs
- public/views/casino-bots.mjs
- public/views/company-courses.mjs
- public/views/education.mjs
- public/views/play-arcade.mjs
- public/views/play-bots.mjs
- public/views/play-casino.mjs
- public/views/play-tetris.mjs
- public/views/play-typing.mjs
- public/views/warehouse-space.mjs
- public/warehouse-space.html
- src/admin.mjs
- src/auth.mjs
- src/diagnostics.mjs
- src/directory.mjs
- src/position-access.mjs
- src/push.mjs
- src/quiz.js
- src/task-access.mjs
- src/worker.mjs
- tests/browser-workflow-67.py
- tests/control-release.test.mjs
- tests/launch-http-fixture.mjs
- tests/launch-http.test.mjs
- tests/operations.test.mjs
- tests/performance.test.mjs
- tests/staff-role-profiles.test.mjs
- tests/workflow-67.html
- tools/browser-assets.sha256.json
- tools/build-browser-assets.mjs
- tools/direct-server.mjs
- tools/home-hybrid.mjs
- tools/hybrid-common.mjs
- tools/package.template.json
- public/net-probe-42/ — заново собраны контрольные данные CSS и JavaScript.
- SHA256SUMS.txt — контрольные суммы файлов архива.
