# Mazda3 OBD (MVP)

Дашборд для Mazda 3 AWD 2019 (BP, 2.5 Skyactiv-G, США) через BLE-адаптер Vgate vLinker FD+.
Expo SDK 55 + React Native 0.83 + react-native-ble-plx.

> **Почему SDK 55, а не новее:** SDK 56+ требует iOS 16.4, а iPhone 6s обновляется максимум до iOS 15.8.
> SDK 55 — последняя версия с минимальной iOS 15.1. Не обновляйте `expo` без этой проверки.

## Структура
```
src/config/mazdaPids.ts       — заголовки блоков, PID-ы, формулы, константы авто (редактируемо)
src/services/bleManager.ts    — BLE: поиск, автоподключение, GATT-автоопределение, очередь команд до '>'
src/services/obdPoller.ts     — init ELM327, цикл опроса с header batching, fallback/backoff PID-ов
src/services/obdParser.ts     — разбор ответов ELM, передача, расход, бортовой компьютер
src/services/mockObdService.ts— симулятор ELM327 + физика авто (Demo Mode)
src/hooks/useObd.ts           — состояние приложения
src/screens/DashboardScreen.tsx — корень: 3 вкладки (Езда / Шины / Двигатель) + таб-бар
src/screens/{Main,Tires,Engine}Screen.tsx — экраны по mazda3-design/DESIGN.md
src/components/ui/*           — Card, TabBar, DemoToggle, Icon (SVG), ScreenHeader
src/theme.ts                  — токены дизайна и пороги UI (Δ шины 0.2 bar, мало топлива ≤ 10 %)
assets/images/                — CarSide / CarTop / MazdaLogo (→ Images.xcassets через plugins/withImageAssets.js)
```

## Важно про Mazda-PID-ы
Стандартные PID-ы Mode 01 (скорость, RPM, MAF, ОЖ, IAT, топливо) надёжны.
UDS-PID-ы Mode 22 (масло, АКПП, AWD, TPMS) и их кодировки взяты из ТЗ и **не проверены на авто**.
Сверьте их с ForScan и поправьте `src/config/mazdaPids.ts` (адрес блока AWD — `ECUS.AWD.tx`,
варианты в `AWD_HEADER_ALTERNATIVES`; коды передач — `GEAR_BYTE_MAP`; TCC — `TCC_BYTE_MAP`).
PID, который 3 раза подряд вернул NO DATA, переключается на `fallbackEcu` (TCM → PCM), затем ставится на паузу.

## Команды
Node установлен в `~/.local/node` (добавьте в PATH: `export PATH=~/.local/node/bin:$PATH`).
```
npm run typecheck      # tsc --noEmit
npm run prebuild:ios   # генерирует ios/
npm run ios:device     # сборка и запуск на iPhone по кабелю
npm start              # Metro для dev-client
```

## iOS-окружение на этом Mac
- CocoaPods 1.16.2 установлен в `~/.gem/ruby/2.6.0/bin` (системный Ruby 2.6, зависимости закреплены на совместимых версиях).
- Перед `pod`/`prebuild`: `export LANG=en_US.UTF-8 PATH=~/.gem/ruby/2.6.0/bin:~/.local/node/bin:$PATH`
- Предупреждения `[Expo-precompiled] ... filter_map` безвредны: Ruby 2.6 не умеет готовые бинарники Expo, модули собираются из исходников.
- `plugins/withPodsDeploymentTarget.js` поднимает iOS-таргет всех Pods до 15.1 (иначе новый Xcode отклоняет AsyncStorage с 13.4).
- `plugins/withUISceneLifecycle.js` — жизненный цикл UIScene (обязателен для iOS 27 SDK): `UIApplicationSceneManifest` в Info.plist, `SceneDelegate.swift` (окно + RN root view в `scene(_:willConnectTo:options:)`), патч `AppDelegate.swift`. Работает с iOS 13+, совместим с 15.1.
- `ios/.xcode.env.local` указывает Xcode путь к Node (`NODE_BINARY`); без него не собирается JS-бандл. Файл не перезаписывается `prebuild`, но пропадёт при `prebuild --clean` — тогда создайте заново:
  `echo "export NODE_BINARY=$HOME/.local/node/bin/node" > ios/.xcode.env.local`

## Веб-версия (PWA, Web Bluetooth)
Та же кодовая база собирается в PWA через Expo Web (react-native-web + Metro).

- `src/services/bleManager.ts` — Web Bluetooth (`navigator.bluetooth`), используется в вебе.
- `src/services/bleManager.native.ts` — react-native-ble-plx, используется в iOS/Android-сборке.
  Metro выбирает файл по платформе; общий контракт — `src/services/bleTypes.ts`.
- Кнопка «Подключить» в вебе — DOM `<button onClick>` (`src/components/ui/ConnectButton.web.tsx`);
  `requestDevice()` вызывается синхронно в обработчике клика (требование user gesture iOS/Bluefy).
- PWA: `public/index.html` (мета-теги iOS, `black-translucent`), `public/manifest.json` (`standalone`),
  иконки 192/512 + apple-touch-icon 180, `public/sw.js` (офлайн-оболочка, только по HTTPS).

```
npm run build       # → web/ (то же: npm run build:web)
npm run web         # dev-сервер
```

**Web Bluetooth работает только в защищённом контексте: HTTPS или localhost.** Чтобы открыть на iPhone
в Bluefy, папку `web/` нужно разместить на HTTPS-хостинге (GitHub Pages, Netlify, Cloudflare Pages и т.п.).
Safari на iPhone Web Bluetooth не поддерживает — там работает только Демо.

## Журнал поездок (вкладка «Поездки»)
- `src/store/tripStore.ts` — Zustand + persist: `localStorage` в вебе, `AsyncStorage` в native (по `Platform.OS`).
- Старт: `rpm > 400` непрерывно 3 с. Стоп: `rpm === 0` непрерывно 10 с, кнопка «Завершить» или нет данных 30 с.
  Раз в секунду интегрируются пробег (`speed × Δt`) и литры (`л/ч по MAF × Δt`), обновляются пики скорости, t АКПП, % AWD.
  Поездки короче 0.1 км не сохраняются. Стоимость = литры × цена (`fuelPriceUah`, по умолчанию 58.50 грн/л).
- Экспорт CSV: `;` и десятичная запятая (Excel/Numbers с русской локалью). В вебе — скачивание/«Поделиться», в native — Share.
- В Демо после остановки машина «глушится» на 13 с, поэтому поездка закрывается и попадает в журнал автоматически.

## Диагностика (вкладка «Диагностика»)
- `src/services/dtcService.ts`: `0101` (MIL, число кодов, мониторы готовности), `03` / `07` / `0A` (активные / отложенные / постоянные),
  `04` (сброс, только после подтверждения, затем повторное сканирование). Запросы broadcast 7DF с `ATH1`, ответы делятся по блокам (7E8 PCM, 7E9 TCM).
- Фоновый опрос приборки на время сканирования ставится на паузу (`ObdPoller.pause()/resume()`).
- Словарь расшифровок: `src/config/dtcDictionary.ts` (стандартные коды SAE J2012). Для неизвестных — категория узла и кнопка поиска.
- Остальные блоки читаются по UDS `19 02` (маска `0D`, при отказе NRC 31 — `FF`): список адресов в `src/config/udsModules.ts`
  (ABS/DSC · AWD 760, приборка 720, BCM 726, EPS 730, RCM 737, 7E2). Для каждого блока — `ATSH`, `ATCRA rx`, явный Flow Control
  (`ATFCSH/ATFCSD 300000/ATFCSM 1`), после обхода адаптер возвращается в `ATFCSM 0`, `ATSH 7DF`, `ATAR`, `ATH0`.
  Статус DTC: подтверждён и активен — «Активная», подтверждён и сейчас в норме — «В памяти», pending — «Отложенная».
  Адреса типичные для Mazda, но не официальные: не ответивший блок показывается как «нет ответа». Mode 04 UDS-коды не стирает.

`metro.config.js` направляет `zustand` на CommonJS-сборку: ESM-сборка содержит `import.meta`, который ломает веб-бандл Metro.

## Деплой на GitHub Pages
- Пути в сборке относительные: `app.json` → `expo.experiments.baseUrl: "."` (скрипты и картинки Expo),
  в `public/index.html`, `public/manifest.json` и `public/sw.js` — `./…`. Сборка работает и в корне домена,
  и в подпапке `https://<username>.github.io/<repo-name>/`.
- `.github/workflows/deploy.yml`: на каждый push в `main` — `npm install`, `npm run typecheck`, `npm run build`,
  публикация папки `web/` через `actions/deploy-pages`. Можно запустить вручную во вкладке Actions.
- Один раз в репозитории на GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
- `web/` в `.gitignore`: сборку делает CI, коммитить её не нужно.
