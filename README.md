# Strength · Stride

Приложение для планирования движения, питания, пауз и отслеживания прогресса. Исходники находятся в `stride/`.

## Запуск

Требуется Node.js 24 или новее:

```sh
cd stride
npm ci
npm run verify
npm run preview
```

Откройте http://localhost:4173. Предпросмотр использует тестовый аккаунт и SQLite в памяти.

Полное описание возможностей и хранения данных: [stride/README.md](stride/README.md).

Сборка `stride/dist/` создаётся командой `npm run build` и не хранится в Git.
