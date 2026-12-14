/** Подтверждение действия через системный диалог браузера. */
export function confirmAction(title: string, message: string, _confirmText: string, onConfirm: () => void) {
  if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`)) onConfirm();
}
