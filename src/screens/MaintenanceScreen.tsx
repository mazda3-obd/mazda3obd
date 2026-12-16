/**
 * Вкладка «Уход» (обновление 4): разделы Обзор · Расходы · ТО, красная «+» — новая запись.
 * Пробег и цена топлива общие с остальным приложением.
 */
import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { SwipePager } from '../components/ui/SwipePager';
import { useMaintenanceStore } from '../store/maintenanceStore';
import { checkPolicyReminders } from '../utils/policyReminders';
import { CareNav, CarePage, PAGES } from './care/CareUi';
import { ExpenseSheet, ExpenseTarget } from './care/ExpenseSheet';
import { ExpensesPage } from './care/ExpensesPage';
import { ItemSheet, ItemTarget, OdometerSheet } from './care/ItemSheet';
import { OverviewPage } from './care/OverviewPage';
import { PolicySheet, PolicyTarget } from './care/PolicySheet';
import { ServicePage } from './care/ServicePage';

const SWIPE_HINT_KEY = 'mazda3obd.careSwipeHint.v1';

export function MaintenanceScreen({ active = true }: { active?: boolean }) {
  const [page, setPage] = useState<CarePage>('overview');
  const [expense, setExpense] = useState<ExpenseTarget>(null);
  const [item, setItem] = useState<ItemTarget>(null);
  const [odoOpen, setOdoOpen] = useState(false);
  const [policy, setPolicy] = useState<PolicyTarget>(null);
  const policies = useMaintenanceStore((s) => s.policies);

  // Напоминания о полисах: при открытии и при возврате на страницу.
  useEffect(() => {
    checkPolicyReminders(policies);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') checkPolicyReminders(useMaintenanceStore.getState().policies);
    });
    return () => sub.remove();
  }, [policies]);

  return (
    <>
      <SwipePager pages={PAGES} value={page} onChange={setPage} active={active} hintKey={SWIPE_HINT_KEY} a11yLabel="Разделы ухода">
        <OverviewPage
          active={active && page === 'overview'}
          onMileage={() => setOdoOpen(true)}
          onEditPolicy={() => setPolicy({ mode: 'edit' })}
          onRenewPolicy={() => setPolicy({ mode: 'renew' })}
          onOpenExpense={(e) => setExpense({ mode: 'edit', expense: e })}
          onGo={setPage}
        />
        <ExpensesPage onOpenExpense={(e) => setExpense({ mode: 'edit', expense: e })} />
        <ServicePage
          onMileage={() => setOdoOpen(true)}
          onEditItem={(it) => setItem({ mode: 'edit', item: it })}
          onAddItem={() => setItem({ mode: 'add' })}
          onReplaced={(it) => setExpense({ mode: 'new', category: 'service', itemIds: [it.id] })}
        />
      </SwipePager>
      <CareNav onAdd={() => setExpense({ mode: 'new', category: page === 'service' ? 'service' : 'fuel' })} />
      <ExpenseSheet target={expense} onClose={() => setExpense(null)} />
      <ItemSheet target={item} onClose={() => setItem(null)} />
      <OdometerSheet visible={odoOpen} onClose={() => setOdoOpen(false)} />
      <PolicySheet target={policy} onClose={() => setPolicy(null)} />
    </>
  );
}

