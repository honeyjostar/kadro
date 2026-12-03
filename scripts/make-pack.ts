// Собрать платный пак Мастерской из папки с шейдерами (.glsl) и шаблонами (.json):
//   npm run pack:make -- ~/kadro-packs-src/blocks --id blocks --name "Блочный пак" --price "99 ₽" --buy https://… [--description "…"]
// Пишет community-plugins/packs/<id>.kpack (зашифрован) и запись в index.json → packs, печатает код покупки.
// Ключи хранятся ВНЕ репозитория: ~/.kadro-packs/keys.json (или KADRO_PACK_KEYS). Пересборка берёт тот же ключ —
// коды, которые уже продали, продолжают работать. Потерял ключ — новые коды только для новой версии пака.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseGlsl } from '../src/shared/gl/glsl';
import { kindOfSource, workshopTemplateId, type PluginKind } from '../src/shared/pluginCatalog';
import { keyToCode, validPack, type PackEntry, type PackPayload } from '../src/shared/packs';
import { isTemplate } from '../src/shared/templates';
import { newPackKey, openPack, sealPack } from '../src/main/packCrypto';

const args = process.argv.slice(2);
const flag = (n: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const dir = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const id = flag('id'), name = flag('name'), price = flag('price') ?? '99 ₽', buy = flag('buy'), description = flag('description');
if (!dir || !id || !name || !buy) {
  console.error('npm run pack:make -- <папка> --id <id> --name "<название>" --buy https://… [--price "99 ₽"] [--description "…"]');
  process.exit(1);
}

const items: PackPayload['items'] = [];
for (const f of fs.readdirSync(dir).sort()) {
  const src = fs.readFileSync(path.join(dir, f), 'utf8');
  if (f.endsWith('.glsl')) {
    const kind = kindOfSource(src);
    if (!kind) throw new Error(`${f}: нет transition() или effect()`);
    items.push({ kind, file: f, src });
  } else if (f.endsWith('.json')) {
    const t = JSON.parse(src) as unknown;
    if (!isTemplate(t) || t.id !== workshopTemplateId(f)) throw new Error(`${f}: не шаблон Kadro или id не ${workshopTemplateId(f)}`);
    items.push({ kind: 'template', file: f, src });
  }
}
if (!items.length) throw new Error('в папке нет .glsl и .json');

const keysFile = process.env.KADRO_PACK_KEYS || path.join(os.homedir(), '.kadro-packs', 'keys.json');
const keys = fs.existsSync(keysFile) ? JSON.parse(fs.readFileSync(keysFile, 'utf8')) as Record<string, string> : {};
const key = keys[id] ? new Uint8Array(Buffer.from(keys[id], 'base64')) : newPackKey();
if (!keys[id]) {
  keys[id] = Buffer.from(key).toString('base64');
  fs.mkdirSync(path.dirname(keysFile), { recursive: true });
  fs.writeFileSync(keysFile, JSON.stringify(keys, null, 2), { mode: 0o600 });
}

const payload: PackPayload = { id, items };
const sealed = sealPack(payload, key);
if (!openPack(sealed, id, key)) throw new Error('пак не расшифровался обратно');
const root = path.resolve('community-plugins');
fs.mkdirSync(path.join(root, 'packs'), { recursive: true });
fs.writeFileSync(path.join(root, 'packs', `${id}.kpack`), sealed);
const buf = Buffer.from(sealed, 'utf8');
const nameOf = (it: PackPayload['items'][number]) => (it.kind === 'template' ? (JSON.parse(it.src) as { name: string }).name : parseGlsl(it.src).name ?? it.file);
const entry: PackEntry = {
  id, name, ...(description ? { description } : {}), price, buy, file: `packs/${id}.kpack`,
  sha256: createHash('sha256').update(buf).digest('hex'), size: buf.length,
  items: items.map((it) => ({ kind: it.kind as PluginKind, name: nameOf(it) })),
};
if (!validPack(entry)) throw new Error('запись пака не прошла проверку (id, цена до 20 знаков, ссылка https)');
const indexFile = path.join(root, 'index.json');
const index = JSON.parse(fs.readFileSync(indexFile, 'utf8')) as { version: 1; plugins: unknown[]; packs?: PackEntry[] };
index.packs = [...(index.packs ?? []).filter((p) => p.id !== id), entry];
fs.writeFileSync(indexFile, `${JSON.stringify(index, null, 2)}\n`);
console.log(`Пак «${name}»: ${items.length} шт., ${buf.length} байт → community-plugins/packs/${id}.kpack`);
console.log(`Код покупки: ${keyToCode(key)}`);
console.log(`Ключ: ${keysFile} — храни его, без него старые коды не откроют новую версию.`);
