# Mazda3 OBD

Телеметрия, журнал поездок, уход и диагностика Mazda 3 AWD 2019 через BLE-адаптер Vgate vLinker FD+.

**Сайт:** https://trepuhalov.github.io/mazda3obd/

## Как открыть
- **iPhone:** в браузере **Bluefy** (Safari не умеет Bluetooth — там работает только Демо).
  Меню Bluefy → «Добавить на экран „Домой“» — откроется как приложение.
- **Компьютер / Android:** Chrome или Edge.

## Команды
Node лежит в `~/.local/node` (`export PATH=~/.local/node/bin:$PATH`).
```
npm start           # dev-сервер в браузере
npm run build       # сборка в web/
npm run typecheck   # проверка типов
```

## Публикация
Каждый push в `main` сам собирает и выкладывает сайт (GitHub Actions → GitHub Pages).

## Важно
Mazda-специфичные данные (масло, АКПП, AWD, давление шин) читаются по кодам, **не проверенным на машине**.
Если значения неверные — сверить с ForScan и поправить `src/config/mazdaPids.ts`.
