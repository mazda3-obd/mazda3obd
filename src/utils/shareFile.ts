/**
 * Отдать текстовый файл пользователю: системное меню «Поделиться», если браузер умеет делиться файлами
 * (iOS-браузеры вроде Bluefy не поддерживают атрибут download), иначе — скачивание через Blob.
 */
export async function shareTextFile(filename: string, content: string, mime = 'text/csv'): Promise<void> {
  // BOM — чтобы Excel/Numbers открыли кириллицу в UTF-8.
  const blob = new Blob(['﻿' + content], { type: `${mime};charset=utf-8` });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  const file = typeof File !== 'undefined' ? new File([blob], filename, { type: mime }) : undefined;
  if (file && nav.canShare?.({ files: [file] })) {
    try {
      // Только файл: title или text iOS при «Сохранить в Файлы» кладёт рядом отдельным текстовым файлом.
      await nav.share({ files: [file] });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function openUrl(url: string) {
  window.open(url, '_blank', 'noopener');
}
