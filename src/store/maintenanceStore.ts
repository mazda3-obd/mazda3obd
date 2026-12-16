import { create } from 'zustand';
import { createJSONStorage, persist, StateStorage } from 'zustand/middleware';
import {
  DEFAULT_ITEMS,
  Expense,
  InsurancePolicy,
  MaintenanceItem,
  itemExpenseChange,
  linkPolicyExpenses,
  mergeEngineService,
  migrateV1Items,
  OdometerSource,
  policyTitle,
  round2,
  todayIso,
} from './careModel';
import { useTripStore } from './tripStore';

export * from './careModel';

/**
 * «Уход»: общий пробег автомобиля, расходы, расходники с «что использую» и страховые полисы.
 *
 * Пробег берётся из OBD (PID 01A6) и оттуда только растёт; ручной ввод доступен всегда. Если блок
 * пробег не отдаёт, к последнему известному значению прибавляется пробег завершённых поездок.
 *
 * Хранилище — тот же ключ localStorage, что и у старой вкладки, версия 2. При первом запуске
 * данные версии 1 переносятся (migrate), а их исходная копия остаётся под ключом LEGACY_COPY_KEY.
 */

export const STORE_KEY = 'mazda3obd.maintenance.v1';
export const LEGACY_COPY_KEY = 'mazda3obd.maintenance.v1.before-update4';
const MAX_ODOMETER_KM = 2_000_000;

export type ExpenseDraft = Omit<Expense, 'id' | 'createdAt'>;
export type ItemDraft = Omit<MaintenanceItem, 'id'>;
export type PolicyDraft = Omit<InsurancePolicy, 'id'>;
export const POLICY_ID = 'osago';

/** Полис во вкладке один и показывается всегда; если их несколько (старые копии) — ближайший к окончанию. */
export const mainPolicy = (ps: InsurancePolicy[]): InsurancePolicy | null =>
  ps.length ? [...ps].sort((a, b) => a.endDate.localeCompare(b.endDate)).find((p) => p.endDate >= todayIso()) ?? ps.reduce((a, b) => (a.endDate > b.endDate ? a : b)) : null;

// ───────────── Хранилище ─────────────

const webStorage: StateStorage = {
  getItem: (k) => (typeof localStorage === 'undefined' ? null : localStorage.getItem(k)),
  setItem: (k, v) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(k, v);
  },
  removeItem: (k) => {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(k);
  },
};

export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const roundKm = (km: number) => Math.round(km * 10) / 10;
const validKm = (km: number) => Number.isFinite(km) && km >= 0 && km < MAX_ODOMETER_KM;
const cloneDefaults = () => DEFAULT_ITEMS.map((d) => ({ ...d, products: d.products.map((p) => ({ ...p })) }));

// ───────────── Связь записей ТО с расходниками ─────────────

/** Стоимость замены одного расходника из записи: его запчасти + доля работы; один расходник — вся сумма. */
function costFor(e: Expense, itemId: string): number {
  const ids = e.replacedItemIds ?? [];
  if (ids.length <= 1) return e.amount;
  const own = (e.parts ?? []).filter((p) => p.fromItemId === itemId).reduce((s, p) => s + (p.price ?? 0), 0);
  return round2(own + (e.labor ?? 0) / ids.length);
}

/** Самая поздняя запись ТО/ремонта, в которой отмечен расходник. */
function latestFor(expenses: Expense[], itemId: string): Expense | undefined {
  return expenses
    .filter((e) => e.replacedItemIds?.includes(itemId))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.odometerKm ?? 0) - (a.odometerKm ?? 0))[0];
}

/** Отмеченные в записи расходники начинают отсчёт заново — если запись не старее их последней замены. */
function applyReplaced(items: MaintenanceItem[], e: Expense): MaintenanceItem[] {
  const ids = new Set(e.replacedItemIds ?? []);
  if (!ids.size) return items;
  return items.map((it) => {
    if (!ids.has(it.id) || (it.lastDoneDate && it.lastDoneDate > e.date)) return it;
    return { ...it, lastDoneKm: e.odometerKm ?? it.lastDoneKm, lastDoneDate: e.date, lastCost: costFor(e, it.id) };
  });
}

/** Запись удалена или из неё сняли расходник — его последняя замена берётся из оставшихся записей. */
function revertReplaced(items: MaintenanceItem[], removed: Expense, expenses: Expense[]): MaintenanceItem[] {
  const ids = new Set(removed.replacedItemIds ?? []);
  return items.map((it) => {
    if (!ids.has(it.id) || it.lastDoneDate !== removed.date || it.lastDoneKm !== (removed.odometerKm ?? it.lastDoneKm)) return it;
    const prev = latestFor(expenses, it.id);
    return prev ? { ...it, lastDoneKm: prev.odometerKm ?? it.lastDoneKm, lastDoneDate: prev.date, lastCost: costFor(prev, it.id) } : it;
  });
}

// ───────────── Стор ─────────────

interface CareState {
  currentOdometerKm: number | null;
  odometerSource: OdometerSource | null;
  /** Когда пробег менялся последний раз (мс). */
  odometerUpdatedAt: number | null;
  /** Последнее чтение из OBD (мс) — поездки, во время которых OBD отвечал, второй раз не прибавляются. */
  lastObdAt: number | null;
  /** Последнее значение из OBD: меньшее из адаптера не принимается. */
  lastObdKm: number | null;
  items: MaintenanceItem[];
  expenses: Expense[];
  policies: InsurancePolicy[];

  setObdOdometer(km: number, at: number): void;
  setManualOdometer(km: number): void;
  /** Резервный учёт: пробег завершённой поездки прибавляется к последнему известному значению. */
  addTripDistance(km: number, tripStart: number, tripEnd: number): void;

  addExpense(d: ExpenseDraft): string;
  updateExpense(id: string, d: ExpenseDraft): void;
  removeExpense(id: string): void;

  /** Единственный полис (автоцивилка): создать или изменить. */
  savePolicy(p: PolicyDraft): void;
  /**
   * «Продлить»: новый срок полиса и расход категории «Страховка» на его цену (если указана).
   * Возвращает id расхода или null.
   */
  renewPolicy(p: PolicyDraft, paid: { date: string; odometerKm?: number; odometerSource: 'obd' | 'manual' }): string | null;

  addItem(d: ItemDraft): string;
  updateItem(id: string, patch: Partial<ItemDraft>): void;
  removeItem(id: string): void;
  restoreDefaults(): void;
}

export const useMaintenanceStore = create<CareState>()(
  persist(
    (set, get) => {
      /** Общие последствия сохранения записи: пробег, цена топлива, полис. */
      const afterSave = (e: Expense) => {
        const s = get();
        if (e.odometerKm !== undefined && e.odometerSource === 'manual' && validKm(e.odometerKm) && (s.currentOdometerKm ?? -1) < e.odometerKm) {
          s.setManualOdometer(e.odometerKm);
        }
        if (e.category === 'fuel' && e.pricePerLiter) {
          const newest = s.expenses.filter((x) => x.category === 'fuel' && x.pricePerLiter).sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? 0) - (a.createdAt ?? 0))[0];
          if (newest?.id === e.id) useTripStore.getState().setFuelPrice(e.pricePerLiter);
        }
      };

      return {
        currentOdometerKm: null,
        odometerSource: null,
        odometerUpdatedAt: null,
        lastObdAt: null,
        lastObdKm: null,
        items: cloneDefaults(),
        expenses: [],
        policies: [],

        setObdOdometer(km, at) {
          if (!validKm(km) || km === 0) return;
          const { lastObdKm } = get();
          // Из OBD пробег только растёт: случайный меньший ответ не откатывает значение.
          if (lastObdKm !== null && km < lastObdKm) return set({ lastObdAt: at });
          set({ currentOdometerKm: roundKm(km), odometerSource: 'obd', odometerUpdatedAt: at, lastObdAt: at, lastObdKm: roundKm(km) });
        },

        setManualOdometer(km) {
          if (!validKm(km)) return;
          set({ currentOdometerKm: roundKm(km), odometerSource: 'manual', odometerUpdatedAt: Date.now() });
        },

        addTripDistance(km, tripStart, tripEnd) {
          const { currentOdometerKm, lastObdAt, odometerUpdatedAt } = get();
          if (currentOdometerKm === null || !(km > 0)) return;
          // OBD отвечал во время поездки — его значение уже включает этот пробег.
          if (lastObdAt !== null && lastObdAt >= tripStart) return;
          // Пробег введён вручную уже после окончания поездки — она в нём учтена.
          if (odometerUpdatedAt !== null && odometerUpdatedAt >= tripEnd) return;
          set({ currentOdometerKm: roundKm(currentOdometerKm + km), odometerSource: 'trips', odometerUpdatedAt: tripEnd });
        },

        addExpense(d) {
          const e: Expense = { ...d, id: newId(), createdAt: Date.now() };
          const s = get();
          set({ expenses: [e, ...s.expenses], items: applyReplaced(s.items, e) });
          afterSave(e);
          return e.id;
        },

        updateExpense(id, d) {
          const s = get();
          const old = s.expenses.find((x) => x.id === id);
          if (!old) return;
          const e: Expense = { ...d, id, createdAt: old.createdAt };
          const expenses = s.expenses.map((x) => (x.id === id ? e : x));
          const others = expenses.filter((x) => x.id !== id);
          let items = revertReplaced(s.items, old, others);
          items = applyReplaced(items, e);
          // Сумму записи полиса поменяли — у полиса та же цена; запись перестала быть страховкой — связь снимается.
          const policies = s.policies.map((p) =>
            p.expenseId !== id ? p : e.category === 'insurance' ? { ...p, price: e.amount > 0 ? e.amount : p.price } : { ...p, expenseId: undefined },
          );
          set({ expenses, items, policies });
          afterSave(e);
        },

        removeExpense(id) {
          const s = get();
          const old = s.expenses.find((x) => x.id === id);
          if (!old) return;
          const expenses = s.expenses.filter((x) => x.id !== id);
          set({
            expenses,
            items: revertReplaced(s.items, old, expenses),
            // Полис остаётся; запись его цены удалена — без связи (при следующем сохранении полиса появится снова).
            policies: s.policies.map((p) => (p.expenseId === id ? { ...p, expenseId: undefined } : p)),
          });
        },

        savePolicy(p) {
          const s = get();
          const cur = mainPolicy(s.policies);
          const id = cur?.id ?? POLICY_ID;
          const linked = cur?.expenseId ? s.expenses.find((e) => e.id === cur.expenseId) : undefined;
          const note = [policyTitle(p.type), p.insurer].filter(Boolean).join(' · ');
          let expenseId = linked?.id;
          if (p.price && p.price > 0) {
            // Цена полиса всегда в расходах: есть запись — меняется её сумма, нет — создаётся (дата — начало срока).
            if (linked) get().updateExpense(linked.id, { ...linked, amount: round2(p.price), note });
            else
              expenseId = get().addExpense({
                category: 'insurance',
                date: p.startDate <= todayIso() ? p.startDate : todayIso(),
                odometerSource: 'manual',
                amount: round2(p.price),
                note,
              });
          } else if (linked) {
            get().removeExpense(linked.id);
            expenseId = undefined;
          }
          set({ policies: [{ ...p, id, expenseId }] });
        },

        renewPolicy(p, paid) {
          const s = get();
          const id = mainPolicy(s.policies)?.id ?? POLICY_ID;
          // Новый срок — новая запись об оплате; запись прошлого срока остаётся в истории.
          const expenseId =
            p.price && p.price > 0
              ? get().addExpense({
                  category: 'insurance',
                  date: paid.date,
                  odometerKm: paid.odometerKm,
                  odometerSource: paid.odometerSource,
                  amount: round2(p.price),
                  note: [policyTitle(p.type), p.insurer].filter(Boolean).join(' · '),
                })
              : undefined;
          set({ policies: [{ ...p, id, expenseId }] });
          return expenseId ?? null;
        },

        addItem(d) {
          const id = newId();
          set({ items: [...get().items, { ...d, id }] });
          return id;
        },

        updateItem(id, patch) {
          set({ items: get().items.map((it) => (it.id === id ? { ...it, ...patch } : it)) });
          // Цены и «Последняя замена» расходника попадают в расходы.
          const it = get().items.find((x) => x.id === id);
          const ch = it ? itemExpenseChange(it, get().expenses) : null;
          if (ch && 'add' in ch) get().addExpense(ch.add);
          else if (ch) get().updateExpense(ch.update.id, ch.update);
        },

        removeItem(id) {
          set({ items: get().items.filter((it) => it.id !== id) });
        },

        restoreDefaults() {
          const have = new Set(get().items.map((i) => i.id));
          set({ items: [...get().items, ...cloneDefaults().filter((p) => !have.has(p.id))] });
        },
      };
    },
    {
      name: STORE_KEY,
      version: 3,
      storage: createJSONStorage(() => webStorage),
      partialize: (s) => ({
        currentOdometerKm: s.currentOdometerKm,
        odometerSource: s.odometerSource,
        odometerUpdatedAt: s.odometerUpdatedAt,
        lastObdAt: s.lastObdAt,
        lastObdKm: s.lastObdKm,
        items: s.items,
        expenses: s.expenses,
        policies: s.policies,
      }),
      migrate: (persisted, version) => migratePersisted(persisted, version) as unknown as CareState,
    },
  ),
);

/** Состояние версии 1 (старая вкладка «Уход») → версия 2. Исходник сохраняется рядом. */
export function migratePersisted(persisted: unknown, version: number): Partial<CareState> {
  const p = (typeof persisted === 'object' && persisted !== null ? persisted : {}) as Record<string, unknown>;
  const v2 = version >= 2 ? (p as Partial<CareState>) : migrateV1(p, version);
  return version >= 3 ? v2 : migrateV2(v2);
}

/** Версия 2 → 3: масло и фильтры одним расходником, цена полиса — запись в расходах. */
export function migrateV2(st: Partial<CareState>): Partial<CareState> {
  const merged = mergeEngineService(Array.isArray(st.items) ? st.items : cloneDefaults(), Array.isArray(st.expenses) ? st.expenses : []);
  const linked = linkPolicyExpenses(Array.isArray(st.policies) ? st.policies : [], merged.expenses);
  return { ...st, items: merged.items, expenses: linked.expenses, policies: linked.policies };
}

function migrateV1(p: Record<string, unknown>, version: number): Partial<CareState> {
  try {
    if (typeof localStorage !== 'undefined' && !localStorage.getItem(LEGACY_COPY_KEY)) {
      localStorage.setItem(LEGACY_COPY_KEY, JSON.stringify({ state: p, version }));
    }
  } catch {
    // нет места — перенос всё равно выполняется
  }
  const { items, expenses } = migrateV1Items(p.items);
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const src = p.odometerSource;
  return {
    currentOdometerKm: num(p.currentOdometerKm),
    odometerSource: src === 'obd' || src === 'manual' || src === 'trips' ? src : null,
    odometerUpdatedAt: num(p.odometerUpdatedAt),
    lastObdAt: num(p.lastObdAt),
    lastObdKm: src === 'obd' ? num(p.currentOdometerKm) : null,
    // Пустой список в v1 — пользователь удалил все карточки; это сохраняется.
    items: Array.isArray(p.items) ? items : cloneDefaults(),
    expenses,
    policies: [],
  };
}
