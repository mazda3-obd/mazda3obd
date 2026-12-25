/**
 * ВРЕМЕННО: «Разведка» — перебор вероятных номеров (DID, UDS 22) у всех блоков, найденных 25.12.2026.
 *
 * Только чтение и только обычная сессия: 10 03 не отправляется, поэтому ABS, руль, камера и радары не
 * меняют режим. Подушки безопасности (737) не опрашиваются. VIN (F190) не запрашивается, а похожий на VIN
 * текст в ответе скрывается. Идёт кусками по 256 номеров; после каждого куска прогресс сохраняется, и
 * следующий запуск продолжает с того же места.
 */
import { rxFor } from '../config/mazdaPids';
import { storage } from '../utils/storage';
import { collectByEcu } from './dtcService';
import { cleanLines, parseVoltage } from './obdParser';
import { compactDids, judge, nrcOf, NRC_NO_DID, NRC_PENDING, NRC_TEXT, resetAdapter, restoreAdapter, SurveyStatus } from './sensorSurvey';
import { ObdTransport } from './transport';

export const RECON_TITLE = 'Разведка';
export const RECON_KEY = 'mazda3obd.recon.v1';
export const RECON_DEMO_KEY = 'mazda3obd.recon.demo.v1';

/** Назначение части блоков — предположение по адресу и номеру детали (со знаком «?»). */
export const RECON_MODULES: Record<string, string> = {
  '706': 'передняя камера?', '707': 'кузовной 66S01?', '720': 'приборка', '721': 'блок 678K2 (1)?', '726': 'кузовной (BCM)',
  '730': 'усилитель руля', '733': 'климат?', '735': 'блок 678K2 (2)?', '740': 'дверь водителя?', '741': 'дверь пассажира?',
  '750': 'ключ / запуск?', '754': 'телематика?', '760': 'ABS / DSC', '764': 'радар?', '784': 'мультимедиа?',
  '7B7': 'задний кузовной (RBCM)?', '7C2': 'кузовной 66S06?', '7C4': 'слепая зона (1)?', '7C5': 'слепая зона (2)?',
  '7C7': 'блок 66S12?', '7E0': 'двигатель', '7E1': 'АКПП', '7F1': 'неизвестный 7F1',
};
const ALL = Object.keys(RECON_MODULES);

export interface ReconChunk {
  tx: string;
  /** Старший байт номера: 0x28 → 2800–28FF. */
  page: number;
}
const chunk = (txs: string[], pages: number[]): ReconChunk[] => txs.flatMap((tx) => pages.map((page) => ({ tx, page })));

/** Порядок — от самого вероятного. Уже проверенное (docs/OBD-NOTES.md) не повторяется. */
export const RECON_PLAN: ReconChunk[] = [
  // Давление в шинах: у Ford и Mazda — 28xx.
  ...chunk(ALL, [0x28]),
  // Ходовая: ABS (скорости колёс, тормоза), коробка, двигатель, руль и неизвестный 7F1 — здесь же ищем муфту.
  ...chunk(['760'], [0x2b, 0x2a, 0x20, 0x1e, 0x33, 0x02, 0x03]),
  ...chunk(['7F1'], [0x1e, 0x20, 0x02, 0x03, 0x2a, 0x2b]),
  ...chunk(['7E1'], [0x1f, 0x11, 0x12, 0x13, 0x02, 0x03]),
  ...chunk(['7E0'], [0x1e, 0x1f, 0x11, 0x13, 0x02, 0x03]),
  ...chunk(['730'], [0x33, 0x30, 0x02, 0x03]),
  // Кузов: 2A/2B — шины у приёмника, 40/41 — двери, свет, температура.
  ...chunk(['7B7', '707', '750', '7C2', '7C7'], [0x2a, 0x2b]),
  ...chunk(['726', '7B7', '707', '750', '7C2', '7C7', '733', '740', '741', '720', '721', '735', '7F1'], [0x40, 0x41]),
  // Общие номера Ford/Mazda: пробег, напряжение, температура.
  ...chunk(ALL, [0xdd]),
];
const PAGE = 256;
export const RECON_TOTAL = RECON_PLAN.length * PAGE;

export interface ReconSweep extends ReconChunk {
  ok: number;
  /** Отказов «такого номера нет» — только число. */
  noDid: number;
  /** Остальные отказы: код → номера. */
  other: Record<string, string[]>;
  none: number;
  /** Блок на связи, но на номера этого куска не отвечает. */
  stopped?: boolean;
}
export interface ReconHit {
  tx: string;
  cmd: string;
  raw: string;
  detail: string;
}
export interface ReconState {
  startedAt: number;
  updatedAt: number;
  activeMs: number;
  runs: number;
  voltage?: number;
  /** Пройденные куски. */
  sweeps: ReconSweep[];
  hits: ReconHit[];
  /** Принимает ли блок три номера в одном запросе. */
  batch: Record<string, boolean>;
}
export interface ReconReport {
  state: ReconState;
  demo: boolean;
  /** Блоки, не ответившие в этом запуске: их куски остались на следующий раз. */
  silent: string[];
  /** Почему остановились раньше конца. */
  stopReason?: string;
}

const TIMEOUT_MS = 2_500;
const SILENCE_LIMIT = 8;
/** Двигатель, приборка, ABS: молчат все три — зажигание выключено, дальше идти незачем. */
const PING = ['7E0', '720', '760'];
const h4 = (n: number) => n.toString(16).toUpperCase().padStart(4, '0');
const keyOf = (c: ReconChunk) => `${c.tx}:${c.page}`;
export const reconDone = (s: ReconState) => {
  const done = new Set(s.sweeps.map(keyOf));
  return RECON_PLAN.filter((c) => done.has(keyOf(c))).length * PAGE;
};

async function load(key: string): Promise<ReconState> {
  try {
    const s = JSON.parse((await storage.getItem(key)) ?? 'null') as ReconState | null;
    if (s && Array.isArray(s.sweeps) && Array.isArray(s.hits) && s.batch) return s;
  } catch {
    // повреждённая запись — начинаем заново
  }
  return { startedAt: Date.now(), updatedAt: Date.now(), activeMs: 0, runs: 0, sweeps: [], hits: [], batch: {} };
}

/** 17 подряд символов из алфавита VIN — такой ответ в журнал не попадает. */
const looksLikeVin = (bytes: number[]) => /[A-HJ-NPR-Z0-9]{17}/.test(String.fromCharCode(...bytes));

export async function runRecon(
  t: ObdTransport,
  opts: { demo?: boolean; shouldStop?: () => boolean; onProgress?: (done: number, total: number, label: string) => void } = {},
): Promise<ReconReport> {
  const key = opts.demo ? RECON_DEMO_KEY : RECON_KEY;
  const s = await load(key);
  const report: ReconReport = { state: s, demo: !!opts.demo, silent: [] };
  const passed = new Set(s.sweeps.map(keyOf));
  const left = RECON_PLAN.filter((c) => !passed.has(keyOf(c)));
  let done = reconDone(s);
  if (left.length === 0) return report;

  const runStart = Date.now();
  const activeBefore = s.activeMs;
  const save = async () => {
    s.updatedAt = Date.now();
    s.activeMs = activeBefore + s.updatedAt - runStart;
    await storage.setItem(key, JSON.stringify(s));
  };
  s.runs++;

  let rx = '';
  const send = async (cmd: string): Promise<{ raw: string; status: SurveyStatus; detail?: string }> => {
    try {
      const raw = await t.send(cmd, TIMEOUT_MS);
      return { raw, ...judge(raw, cmd, rx) };
    } catch (e) {
      if (!t.isConnected()) throw e;
      return { raw: '', status: 'error' };
    }
  };
  /** Один номер: короткий запрос; положительный и отложенный ответ перечитываются целиком. */
  const readDid = async (d: string) => {
    const r = await send(`22${d} 1`);
    if (r.status !== 'ok' && !(r.status === 'negative' && nrcOf(r.raw, rx) === NRC_PENDING)) return r;
    const full = await send(`22${d}`);
    return full.status === 'ok' || full.status === 'negative' ? full : r;
  };
  const isMissing = (r: { raw: string; status: SurveyStatus }) => r.status === 'negative' && nrcOf(r.raw, rx) === NRC_NO_DID;

  /**
   * Можно ли спрашивать по три номера: существующий номер должен находиться и первым, и последним среди
   * несуществующих. Иначе блок отвергает весь запрос из-за одного лишнего — и мы бы пропустили находку.
   */
  const testBatch = async (): Promise<boolean> => {
    let good = '';
    for (const d of ['F188', '0202']) {
      if ((await readDid(d)).status === 'ok') {
        good = d;
        break;
      }
    }
    if (!good) return false;
    const miss: string[] = [];
    for (const d of ['2813', '2A0E', '2BFE', '1EFE', '40FE']) {
      if (miss.length < 2 && isMissing(await readDid(d))) miss.push(d);
    }
    if (miss.length < 2) return false;
    const found = async (dids: string[]) => {
      const r = await send(`22${dids.join('')}`);
      const p = collectByEcu(r.raw, [rx]).get(rx);
      return !!p && p[0] === 0x62 && h4(p[1] * 256 + p[2]) === good;
    };
    return (await found([good, ...miss])) && (await found([...miss, good]));
  };

  const alive = async () => {
    for (let i = 0; i < 2; i++) {
      const r = await send('3E00');
      if (r.status === 'ok' || r.status === 'negative') return true;
    }
    return false;
  };

  try {
    await resetAdapter(t);
    s.voltage = parseVoltage(await t.send('ATRV').catch(() => '')) ?? s.voltage;
    for (const c of ['ATH1', 'ATFCSH 7E0', 'ATFCSD 300000', 'ATFCSM 1']) await t.send(c);
    const silent = new Set<string>();
    let current = '';
    const select = async (tx: string) => {
      rx = rxFor(tx);
      await t.send(`ATSH ${tx}`);
      await t.send(`ATCRA ${rx}`);
      await t.send(`ATFCSH ${tx}`);
      current = tx;
      return alive();
    };
    let ignition = false;
    for (const tx of PING) if (!ignition) ignition = await select(tx);
    if (!ignition) report.stopReason = 'блоки молчат — проверьте, что зажигание включено';
    for (const c of ignition ? left : []) {
      if (opts.shouldStop?.()) {
        report.stopReason = 'остановлена кнопкой';
        break;
      }
      if (silent.has(c.tx)) continue;
      const name = `${c.tx} ${RECON_MODULES[c.tx]}`;
      if (current !== c.tx) {
        opts.onProgress?.(done, RECON_TOTAL, name);
        if (!(await select(c.tx))) {
          silent.add(c.tx);
          continue;
        }
      }
      s.batch[c.tx] ??= await testBatch();

      const sw: ReconSweep = { ...c, ok: 0, noDid: 0, other: {}, none: 0 };
      const hits: ReconHit[] = [];
      const size = s.batch[c.tx] ? 3 : 1;
      let quiet = 0;
      let halted = false;
      for (let i = 0; i < PAGE && !sw.stopped; i += size) {
        if (opts.shouldStop?.()) {
          halted = true;
          break;
        }
        const dids = Array.from({ length: Math.min(size, PAGE - i) }, (_, k) => h4(c.page * 256 + i + k));
        // Отказ «нет такого номера» на всю тройку — все три не существуют; любой другой ответ разбираем по одному.
        if (dids.length > 1 && isMissing(await send(`22${dids.join('')} 1`))) {
          sw.noDid += dids.length;
          quiet = 0;
        } else {
          for (const d of dids) {
            const r = await readDid(d);
            if (r.status === 'ok') {
              sw.ok++;
              quiet = 0;
              const vin = looksLikeVin(collectByEcu(r.raw, [rx]).get(rx) ?? []);
              hits.push({ tx: c.tx, cmd: `22${d}`, raw: vin ? 'скрыт' : cleanLines(r.raw).join(' / '), detail: vin ? 'текст, похожий на VIN, — скрыт' : (r.detail ?? '') });
            } else if (r.status === 'negative') {
              quiet = 0;
              if (isMissing(r)) sw.noDid++;
              else (sw.other[nrcOf(r.raw, rx)] ??= []).push(`22${d}`);
            } else {
              sw.none++;
              if (++quiet >= SILENCE_LIMIT) {
                sw.stopped = true;
                break;
              }
            }
          }
        }
        opts.onProgress?.(done + i, RECON_TOTAL, `${name} · найдено ${s.hits.length + hits.length}`);
      }
      // Недочитанный кусок не сохраняется: в следующий раз он пройдёт целиком.
      if (halted) {
        report.stopReason = 'остановлена кнопкой';
        break;
      }
      if (sw.stopped && !(await alive())) {
        silent.add(c.tx);
        continue;
      }
      s.sweeps.push(sw);
      s.hits.push(...hits);
      done += PAGE;
      await save();
    }
    report.silent = [...silent];
  } catch (e) {
    // Пройденное уже сохранено — отдаём отчёт, а не ошибку.
    report.stopReason = `прервана: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    await restoreAdapter(t);
  }
  await save();
  opts.onProgress?.(done, RECON_TOTAL, 'Готово');
  return report;
}

export function reconToText(r: ReconReport): string {
  const { state: s } = r;
  const done = reconDone(s);
  const out: string[] = ['Mazda3 OBD — журнал датчиков'];
  out.push(`${RECON_TITLE} · обычная сессия · пройдено ${done} из ${RECON_TOTAL} номеров (${Math.floor((done / RECON_TOTAL) * 100)}%)`);
  out.push(`Дата: ${new Date(s.updatedAt).toLocaleString('ru-RU')} · запусков: ${s.runs} · всего ${Math.round(s.activeMs / 1000)} с${r.demo ? ' · ДЕМО (симулятор)' : ''}`);
  out.push(`Напряжение: ${s.voltage ?? '—'} V`);
  if (r.stopReason) out.push(`Остановка: ${r.stopReason}`);
  if (r.silent.length) out.push(`Не ответили в этом запуске: ${r.silent.join(', ')}`);
  out.push('', `== Найдено: ${s.hits.length} ==`);
  for (const h of s.hits) out.push(`${h.tx} ${h.cmd}  ${h.detail}`);
  out.push('', '== По блокам ==');
  for (const tx of ALL) {
    const list = s.sweeps.filter((x) => x.tx === tx).sort((a, b) => a.page - b.page);
    if (!list.length) continue;
    out.push(`-- ${tx} → ${rxFor(tx)} · ${RECON_MODULES[tx]} · ${s.batch[tx] ? 'по 3 номера' : 'по 1 номеру'}`);
    for (const x of list) {
      out.push(`   ${h4(x.page * 256)}–${h4(x.page * 256 + 255)}: ответили ${x.ok}, нет номера ${x.noDid}, тишина ${x.none}${x.stopped ? ' · прерван: на эти номера не отвечает' : ''}`);
      for (const [code, dids] of Object.entries(x.other)) out.push(`      7F 22 ${code} (${NRC_TEXT[code] ?? 'другая причина'}): ${dids.length} — ${compactDids(dids)}`);
    }
  }
  out.push('', '== Сырые ответы ==');
  for (const h of s.hits) out.push(`${h.tx} ${h.cmd} ${h.raw}`);
  return out.join('\n');
}
