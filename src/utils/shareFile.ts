import { Linking, Platform, Share } from 'react-native';

/**
 * Отдать текстовый файл пользователю: в браузере — скачивание через Blob,
 * в native — системное меню «Поделиться» (сохранить в Файлы, отправить в мессенджер).
 */
export async function shareTextFile(filename: string, content: string, mime = 'text/csv'): Promise<void> {
  if (Platform.OS === 'web') {
    // BOM — чтобы Excel/Numbers открыли кириллицу в UTF-8.
    const blob = new Blob(['﻿' + content], { type: `${mime};charset=utf-8` });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    const file = typeof File !== 'undefined' ? new File([blob], filename, { type: mime }) : undefined;
    // iOS-браузеры (Bluefy) не умеют download-атрибут — там системный share sheet.
    if (file && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: filename });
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
    return;
  }
  await Share.share({ title: filename, message: content });
}

export function openUrl(url: string) {
  if (Platform.OS === 'web') window.open(url, '_blank', 'noopener');
  else void Linking.openURL(url);
}
