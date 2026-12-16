/**
 * Фото чеков и заказ-нарядов. localStorage для картинок мал, поэтому фото уменьшается
 * (длинная сторона до 1280 px, JPEG 0.7) и хранится в IndexedDB браузера; в записи — ссылка 'idb:<id>'.
 * В JSON-копию фото не входят.
 */

const DB = 'mazda3obd-receipts';
const STORE = 'photos';
const MAX_SIDE = 1280;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('Браузер не хранит фото (нет IndexedDB).'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB недоступна'));
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const req = run(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).finally(() => db.close());
}

function downscale(file: File): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * k);
      canvas.height = Math.round(img.naturalHeight * k);
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Не удалось сжать фото.'))), 'image/jpeg', 0.7);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Это не картинка.'));
    };
    img.src = url;
  });
}

/** Окно выбора фото (камера или галерея). Вызывать прямо из нажатия. */
export function pickReceiptPhoto(onSaved: (uri: string) => void, onError: (msg: string) => void) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.style.display = 'none';
  input.onchange = async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    try {
      const blob = await downscale(file);
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      await tx('readwrite', (s) => s.put(blob, id));
      onSaved(`idb:${id}`);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };
  document.body.appendChild(input);
  input.click();
}

/** Ссылка для <img>; не забыть URL.revokeObjectURL. */
export async function receiptPhotoUrl(uri: string): Promise<string | null> {
  if (!uri.startsWith('idb:')) return uri;
  try {
    const blob = await tx<Blob | undefined>('readonly', (s) => s.get(uri.slice(4)) as IDBRequest<Blob | undefined>);
    return blob ? URL.createObjectURL(blob) : null;
  } catch {
    return null;
  }
}

export async function deleteReceiptPhoto(uri: string | undefined) {
  if (!uri?.startsWith('idb:')) return;
  try {
    await tx('readwrite', (s) => s.delete(uri.slice(4)));
  } catch {
    // фото уже нет — ничего страшного
  }
}
