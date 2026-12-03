// Платные паки Мастерской: набор переходов, эффектов и шаблонов одним зашифрованным файлом (packs/<id>.kpack рядом
// с index.json). Купил — получил код KP-…; код и есть ключ: Kadro расшифровывает пак у себя, без сервера и аккаунта.
// Код открывает только свой пак (ключ привязан к id пака). Это не DRM: купленный код можно переслать, как и файлы —
// цена маленькая, расчёт на честных. Здесь — общий для окна, main и скрипта код (без Node и DOM).
import type { PluginKind } from './pluginCatalog';

export const MAX_PACK_BYTES = 4 * 1024 * 1024;
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // без 0/O и 1/I — не перепутать
const KEY_CHARS = 26; // 128 бит ключа по 5 бит на знак
const GROUPS = [5, 5, 5, 5, 7];

export interface PackItemInfo { kind: PluginKind; name: string }
/** Пак в index.json (поле packs). Старые Kadro это поле не читают. */
export interface PackEntry {
  id: string;            // blocks
  name: string;
  description?: string;
  price: string;         // «99 ₽» — как показать
  buy: string;           // где купить (https)
  file: string;          // packs/blocks.kpack
  sha256: string;
  size: number;
  items: PackItemInfo[]; // что внутри — показать до покупки
}
/** Что видит окно: locked — не куплен, owned — куплен и стоит, update — куплен, вышла новая версия. */
export interface PackState extends PackEntry { state: 'locked' | 'owned' | 'update' }
/** Содержимое пака после расшифровки. */
export interface PackPayload { id: string; items: { kind: PluginKind; file: string; src: string }[] }

const KINDS: PluginKind[] = ['transition', 'effect', 'template'];

export function validPack(x: unknown): x is PackEntry {
  if (!x || typeof x !== 'object') return false;
  const e = x as Record<string, unknown>;
  const str = (v: unknown, max: number) => typeof v === 'string' && !!v.trim() && v.length <= max;
  if (typeof e.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(e.id)) return false;
  if (e.file !== `packs/${e.id}.kpack`) return false;
  if (!str(e.name, 80) || !str(e.price, 20)) return false;
  if (typeof e.buy !== 'string' || !/^https:\/\/[^\s"'<>]{3,300}$/.test(e.buy)) return false;
  if (e.description !== undefined && !str(e.description, 300)) return false;
  if (typeof e.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(e.sha256)) return false;
  if (typeof e.size !== 'number' || e.size <= 0 || e.size > MAX_PACK_BYTES) return false;
  if (!Array.isArray(e.items) || !e.items.length || e.items.length > 50) return false;
  return e.items.every((it) => !!it && typeof it === 'object' && KINDS.includes((it as PackItemInfo).kind) && str((it as PackItemInfo).name, 80));
}

/** Содержимое пака после расшифровки: только известные виды и безопасные имена файлов. */
export function validPayload(x: unknown, id: string): x is PackPayload {
  if (!x || typeof x !== 'object') return false;
  const p = x as Record<string, unknown>;
  if (p.id !== id || !Array.isArray(p.items) || !p.items.length || p.items.length > 50) return false;
  return p.items.every((it) => {
    if (!it || typeof it !== 'object') return false;
    const i = it as Record<string, unknown>;
    if (!KINDS.includes(i.kind as PluginKind) || typeof i.src !== 'string' || typeof i.file !== 'string') return false;
    const ext = i.kind === 'template' ? 'json' : 'glsl';
    return new RegExp(`^[A-Za-z0-9][\\w.-]{0,59}\\.${ext}$`).test(i.file);
  });
}

function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
const checkChar = (body: string) => ABC[fnv(`kadro-pack|${body}`) % ABC.length];

/** 16 байт ключа → код KP-XXXXX-XXXXX-XXXXX-XXXXX-XXXXXXX (26 знаков ключа + проверочный). */
export function keyToCode(key: Uint8Array): string {
  if (key.length !== 16) throw new Error('key must be 16 bytes');
  let bits = 0, acc = 0, body = '';
  for (const b of key) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 5) { body += ABC[(acc >>> (bits - 5)) & 31]; bits -= 5; }
    acc &= (1 << bits) - 1;
  }
  if (bits) body += ABC[(acc << (5 - bits)) & 31];
  const all = body + checkChar(body);
  const parts: string[] = [];
  let at = 0;
  for (const g of GROUPS) { parts.push(all.slice(at, at + g)); at += g; }
  return `KP-${parts.join('-')}`;
}

/** Введённый код → 16 байт ключа; null — не код пака, 'typo' — похоже на код, но с опечаткой. */
export function codeToKey(input: string): Uint8Array | 'typo' | null {
  const c = input.toUpperCase().replace(/^\s*KP[-\s]*/, '').replace(/[^A-Z0-9]/g, '');
  if (c.length !== KEY_CHARS + 1 || ![...c].every((x) => ABC.includes(x))) return null;
  const body = c.slice(0, KEY_CHARS);
  if (checkChar(body) !== c[KEY_CHARS]) return 'typo';
  const out = new Uint8Array(16);
  let bits = 0, acc = 0, n = 0;
  for (const ch of body) {
    acc = (acc << 5) | ABC.indexOf(ch); bits += 5;
    if (bits >= 8 && n < 16) { out[n++] = (acc >>> (bits - 8)) & 255; bits -= 8; }
    acc &= (1 << bits) - 1;
  }
  return out;
}

/** Данные, к которым привязано шифрование: код от одного пака не расшифрует другой. */
export const packAad = (id: string): string => `kadro-pack|${id}`;
