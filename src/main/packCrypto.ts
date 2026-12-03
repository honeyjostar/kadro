// Шифрование платных паков: AES-128-GCM, ключ — из кода покупателя (shared/packs), привязка к id пака.
// Без Electron — им пользуются и main, и скрипт scripts/make-pack.ts, и тесты.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { packAad, validPayload, type PackPayload } from '../shared/packs';

interface Sealed { v: 1; iv: string; tag: string; data: string }

export function sealPack(p: PackPayload, key: Uint8Array): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-128-gcm', Buffer.from(key), iv);
  c.setAAD(Buffer.from(packAad(p.id)));
  const data = Buffer.concat([c.update(JSON.stringify(p), 'utf8'), c.final()]);
  const s: Sealed = { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
  return `${JSON.stringify(s)}\n`;
}

/** Расшифровать пак; null — ключ не от этого пака или файл повреждён. */
export function openPack(text: string, id: string, key: Uint8Array): PackPayload | null {
  try {
    const s = JSON.parse(text) as Sealed;
    if (s.v !== 1) return null;
    const d = createDecipheriv('aes-128-gcm', Buffer.from(key), Buffer.from(s.iv, 'base64'));
    d.setAAD(Buffer.from(packAad(id)));
    d.setAuthTag(Buffer.from(s.tag, 'base64'));
    const plain = Buffer.concat([d.update(Buffer.from(s.data, 'base64')), d.final()]).toString('utf8');
    const p = JSON.parse(plain) as unknown;
    return validPayload(p, id) ? p : null;
  } catch { return null; }
}

export const newPackKey = (): Uint8Array => new Uint8Array(randomBytes(16));
