# Mazda3 OBD

Веб-приложение (PWA) — телеметрия и диагностика Mazda 3 AWD 2019 (BP, 2.5 Skyactiv-G, США)
через BLE-адаптер Vgate vLinker FD+ (ELM327) по Web Bluetooth.

**Адрес:** https://trepuhalov.github.io/mazda3obd/

- **iPhone:** открыть в браузере **Bluefy** (Safari Web Bluetooth не поддерживает — там работает только Демо).
  Через меню Bluefy можно добавить на главный экран — откроется без адресной строки.
- **Компьютер / Android:** Chrome или Edge.
- Web Bluetooth работает только по HTTPS или на `localhost`.

Стек: Expo Web (React Native Web + Metro), TypeScript, Zustand.

## Команды
Node установлен в `~/.local/node` (`export PATH=~/.local/node/bin:$PATH`).
```
npm start           # dev-сервер в браузере
npm run build       # сборка в web/
npm run serve       # раздать web/ локально
npm run typecheck   # tsc --noEmit
```

## Структура
```
src/config/mazdaPids.ts         — заголовки блоков, PID-ы, формулы, константы авто (редактируемо)
src/config/udsModules.ts        — блоки для чтения кодов по UDS
src/config/dtcDictionary.ts     — расшифровки кодов ошибок на русском
src/services/bleManager.ts      — Web Bluetooth: выбор адаптера, автоподключение, поиск notify/write-характеристик,
                                  очередь команд до '>', таймауты, переподключение
src/services/obdPoller.ts       — init ELM327, цикл опроса с header batching, fallback/backoff PID-ов, пауза для диагностики
src/services/obdParser.ts       — разбор ответов ELM, передача, расход, бортовой компьютер
src/services/dtcService.ts      — OBD-II 0101/03/07/0A/04 и UDS 19 02
src/services/mockObdService.ts  — симулятор ELM327 + физика авто (Демо)
src/store/tripStore.ts          — журнал поездок (Zustand + localStorage)
src/hooks/useObd.ts             — состояние подключения и опроса
src/screens/                    — Приборка (Езда / Шины / Двигатель), Поездки, Диагностика
src/components/                 — UI-компоненты, плашка текущей поездки
src/theme.ts                    — токены дизайна (mazda3-design/DESIGN.md) и пороги UI
public/                         — index.html, manifest.json, sw.js, иконки
```

## Подключение
- Кнопка «Подключить» — DOM `<button onClick>` (`src/components/ui/ConnectButton.tsx`): `navigator.bluetooth.requestDevice()`
  вызывается синхронно в обработчике клика — требование user gesture в Bluefy/Chrome.
- `requestDevice({ acceptAllDevices: true, optionalServices: [18f0, ffe0, e7810a71…, 49535343…, fff0] })`, затем
  перебор сервисов и выбор пары характеристик notify + write / writeWithoutResponse. Запись кусками по 20 байт.
- Последний адаптер запоминается; при следующем запуске — автоподключение, если браузер поддерживает `getDevices()`.

## Важно про Mazda-PID-ы
Стандартные PID-ы Mode 01 (скорость, RPM, MAF, ОЖ, IAT, топливо) надёжны.
UDS-PID-ы Mode 22 (масло, АКПП, AWD, TPMS) и их кодировки **не проверены на авто**.
Сверьте их с ForScan и поправьте `src/config/mazdaPids.ts` (адрес блока AWD — `ECUS.AWD.tx`,
варианты в `AWD_HEADER_ALTERNATIVES`; коды передач — `GEAR_BYTE_MAP`; TCC — `TCC_BYTE_MAP`).
PID, который 3 раза подряд вернул NO DATA, переключается на `fallbackEcu` (TCM → PCM), затем ставится на паузу.

## Журнал поездок (вкладка «Поездки»)
- Старт: `rpm > 400` непрерывно 3 с. Стоп: `rpm === 0` непрерывно 10 с, кнопка «Завершить» или нет данных 30 с.
  Раз в секунду интегрируются пробег (`speed × Δt`) и литры (`л/ч по MAF × Δt`), обновляются пики скорости, t АКПП, % AWD.
  Поездки короче 0.1 км не сохраняются. Стоимость = литры × цена (`fuelPriceUah`, по умолчанию 58.50 грн/л).
- Экспорт CSV: `;` и десятичная запятая (Excel/Numbers с русской локалью); «Поделиться» или скачивание файла.
- В Демо после остановки машина «глушится» на 13 с, поэтому поездка закрывается и попадает в журнал автоматически.

## Диагностика (вкладка «Диагностика»)
- OBD-II: `0101` (MIL, число кодов, мониторы готовности), `03` / `07` / `0A` (активные / отложенные / постоянные),
  `04` (сброс, только после подтверждения, затем повторное сканирование). Broadcast 7DF с `ATH1`, ответы делятся по блокам.
- Фоновый опрос приборки на время сканирования ставится на паузу (`ObdPoller.pause()/resume()`).
- Остальные блоки — UDS `19 02` (маска `0D`, при отказе NRC 31 — `FF`), адреса в `src/config/udsModules.ts`
  (ABS/DSC · AWD 760, приборка 720, BCM 726, EPS 730, RCM 737, 7E2). Для каждого блока — `ATSH`, `ATCRA rx`, явный Flow Control
  (`ATFCSH/ATFCSD 300000/ATFCSM 1`); после обхода адаптер возвращается в `ATFCSM 0`, `ATSH 7DF`, `ATAR`, `ATH0`.
  Статус DTC: подтверждён и активен — «Активная», подтверждён и сейчас в норме — «В памяти», pending — «Отложенная».
  Адреса типичные для Mazda, но не официальные: не ответивший блок показывается как «нет ответа». Mode 04 UDS-коды не стирает.
- Для неизвестных кодов — категория узла и кнопка поиска расшифровки.

## Деплой (GitHub Pages)
- `.github/workflows/deploy.yml`: на каждый push в `main` — `npm install`, `npm run typecheck`, `npm run build`,
  публикация `web/` через `actions/deploy-pages`. Можно запустить вручную во вкладке Actions.
- Пути в сборке относительные (`app.json` → `experiments.baseUrl: "."`, в `public/` — `./…`), поэтому сайт работает
  и в корне домена, и в подпапке `/<repo-name>/`.
- `web/` в `.gitignore`: сборку делает CI.

`metro.config.js` направляет `zustand` на CommonJS-сборку: ESM-сборка содержит `import.meta`, который ломает веб-бандл Metro.
