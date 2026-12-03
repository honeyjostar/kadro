// Плагины-шейдеры пользователя: %USERPROFILE%\.kadro\plugins\transitions\*.glsl и …\effects\*.glsl.
// Файлы читаются как текст и уходят в окно — там они разбираются и собираются (WebGL). Папка
// отслеживается: сохранил файл — Kadro подхватил его сразу.
import { tx } from '../shared/i18n';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './bins';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { net, shell } from 'electron';
import {
  CATALOG_URL, MAX_PLUGIN_BYTES, kindOfSource, pluginDirName, safePluginFile, validEntry, workshopTemplateId,
  type CatalogEntry, type CatalogItem, type CatalogResult, type InstallResult, type PackResult, type PluginKind,
} from '../shared/pluginCatalog';
import { MAX_PACK_BYTES, codeToKey, validPack, type PackEntry, type PackState } from '../shared/packs';
import { openPack } from './packCrypto';
import { parseGlsl } from '../shared/gl/glsl';
import { isTemplate } from '../shared/templates';

export interface PluginFile { kind: 'transition' | 'effect'; file: string; src: string }

const MAX_BYTES = 256 * 1024;
const DIRS = { transition: 'transitions', effect: 'effects' } as const;

export const pluginsDir = (): string => path.join(dataDir(), 'plugins');

const README = `Плагины Kadro
=============

Здесь лежат ваши переходы и эффекты на GLSL (язык шейдеров видеокарты):

  transitions\\  — переходы: файл .glsl с функцией  vec4 transition(vec2 uv)
  effects\\      — эффекты:  файл .glsl с функцией  vec4 effect(vec2 uv)

Сохранили файл — он сразу появится в Kadro (раздел «Переходы» или «Эффекты» → «Плагины»).
Ошибка в шейдере показывается в «Настройках» → «Плагины», остальное продолжает работать.

Переходы — в формате gl-transitions (https://gl-transitions.com): любой оттуда можно просто
скопировать в файл. Примеры эффектов — в папке examples\\ (перенесите файл в effects\\, чтобы включить).

Подробная инструкция: https://github.com/honeyjostar/kadro/blob/master/docs/PLUGINS.md
`;

const EXAMPLE_EFFECT = `// Name: Пример — сепия с виньеткой
// Author: Kadro
// License: MIT
// Description: Тёплый старый снимок с затемнёнными углами
// Tags: color, retro
// @range(0, 1) Виньетка
uniform float vignette; // = 0.6

vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  float g = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  vec3 sepia = vec3(g * 1.07, g * 0.87, g * 0.68);
  float d = distance(uv, vec2(0.5));
  float v = 1.0 - vignette * smoothstep(0.35, 0.75, d);
  return vec4(mix(c.rgb, sepia * v, amount), c.a);
}
`;

const EXAMPLE_TRANSITION = `// Name: Пример — диагональная шторка
// Author: Kadro
// License: MIT
// Description: Мягкая шторка из левого верхнего угла
// Tags: wipe
// @range(0.01, 0.5) Мягкость края
uniform float softness; // = 0.1

vec4 transition(vec2 uv) {
  float d = (uv.x + (1.0 - uv.y)) * 0.5;
  float m = smoothstep(progress * (1.0 + softness) - softness, progress * (1.0 + softness), d);
  return mix(getToColor(uv), getFromColor(uv), m);
}
`;

/** Создать папки плагинов с памяткой и примерами (примеры не подключаются, пока их не перенесут). */
export function ensurePluginDirs(): string {
  const root = pluginsDir();
  for (const d of [...Object.values(DIRS), 'examples']) fs.mkdirSync(path.join(root, d), { recursive: true });
  const put = (f: string, text: string) => { const p = path.join(root, f); if (!fs.existsSync(p)) fs.writeFileSync(p, text); };
  put('README.txt', README);
  put(path.join('examples', 'sepia-vignette.glsl'), EXAMPLE_EFFECT);
  put(path.join('examples', 'diagonal-wipe.glsl'), EXAMPLE_TRANSITION);
  return root;
}

export function listPlugins(): PluginFile[] {
  const out: PluginFile[] = [];
  for (const [kind, dir] of Object.entries(DIRS) as [PluginFile['kind'], string][]) {
    const d = path.join(pluginsDir(), dir);
    let names: string[] = [];
    try { names = fs.readdirSync(d); } catch { continue; }
    for (const n of names.sort((a, b) => a.localeCompare(b))) {
      if (!/\.(glsl|frag)$/i.test(n)) continue;
      const file = path.join(d, n);
      try {
        const st = fs.statSync(file);
        if (!st.isFile() || st.size > MAX_BYTES) continue;
        out.push({ kind, file, src: fs.readFileSync(file, 'utf8') });
      } catch { /* файл занят редактором — подхватим при следующем сохранении */ }
    }
  }
  return out;
}

/** Следить за папками плагинов; onChange — не чаще раза в 300 мс. */
export function watchPlugins(onChange: (list: PluginFile[]) => void): () => void {
  const watchers: fs.FSWatcher[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const fire = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; onChange(listPlugins()); }, 300);
  };
  for (const dir of Object.values(DIRS)) {
    try { watchers.push(fs.watch(path.join(pluginsDir(), dir), fire)); } catch { /* папки нет — создадим при открытии */ }
  }
  return () => { watchers.forEach((w) => w.close()); if (timer) clearTimeout(timer); };
}

// ---------- каталог и установка ----------

const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const catalogUrl = () => process.env.KADRO_PLUGINS_URL || CATALOG_URL;

/** Текст по адресу: https — через сеть Electron (прокси Windows учитываются), file:// — с диска (тесты). */
async function fetchText(url: string, limit: number, timeoutMs = 15_000): Promise<string> {
  if (url.startsWith('file:')) {
    const p = fileURLToPath(url);
    if (fs.statSync(p).size > limit) throw new Error(tx('Слишком большой файл'));
    return fs.readFileSync(p, 'utf8');
  }
  if (!url.startsWith('https://')) throw new Error(tx('Только https'));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await net.fetch(url, { signal: ctl.signal, headers: { 'Cache-Control': 'no-cache' } });
    if (!r.ok) throw new Error(tx('Сервер ответил {0}', r.status));
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > limit) throw new Error(tx('Слишком большой файл'));
    return buf.toString('utf8');
  } finally { clearTimeout(timer); }
}

let cache: { url: string; items: CatalogItem[]; packs: PackEntry[] } | null = null;

/** Купленные паки: id → ключ (base64) и SHA-256 поставленной версии — чтобы показать «Куплено» и обновить без кода. */
type Owned = Record<string, { key: string; sha256: string }>;
const packsFile = () => path.join(dataDir(), 'packs.json');
function readOwned(): Owned {
  try { const j = JSON.parse(fs.readFileSync(packsFile(), 'utf8')) as unknown; return j && typeof j === 'object' && !Array.isArray(j) ? j as Owned : {}; } catch { return {}; }
}
const packState = (e: PackEntry, o: Owned): PackState['state'] => (!o[e.id] ? 'locked' : o[e.id].sha256 === e.sha256 ? 'owned' : 'update');

/** Куда ставится запись каталога: шейдер — в папку плагинов, шаблон — в «Мои шаблоны» под именем ws-<файл>.json. */
function localFile(kind: PluginKind, fileName: string): string {
  if (kind === 'template') return path.join(dataDir(), 'templates', `${workshopTemplateId(fileName)}.json`);
  return path.join(pluginsDir(), pluginDirName(kind), fileName);
}
function localState(e: CatalogEntry): CatalogItem['state'] {
  const f = localFile(e.kind, e.file.split('/')[1]);
  try { return sha256(fs.readFileSync(f)) === e.sha256 ? 'installed' : 'update'; } catch { return 'new'; }
}

/** Скачать каталог и тексты всех шейдеров (они маленькие) — для живых превью. */
export async function loadCatalog(): Promise<CatalogResult> {
  const url = catalogUrl();
  try {
    const index = JSON.parse(await fetchText(url, 1024 * 1024)) as { version?: number; plugins?: unknown[]; packs?: unknown[] };
    if (index.version !== 1 || !Array.isArray(index.plugins)) throw new Error(tx('Каталог в непонятном формате — обнови Kadro'));
    const entries = index.plugins.filter(validEntry).slice(0, 300);
    const base = url.slice(0, url.lastIndexOf('/') + 1);
    const items: CatalogItem[] = [];
    const queue = [...entries];
    const worker = async () => {
      for (let e = queue.shift(); e; e = queue.shift()) {
        try {
          const src = await fetchText(base + e.file, MAX_PLUGIN_BYTES);
          if (sha256(Buffer.from(src, 'utf8')) !== e.sha256) continue; // файл не совпал со списком — пропускаем
          items.push({ ...e, src, state: localState(e) });
        } catch { /* один файл не скачался — остальные покажем */ }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    const order = new Map(entries.map((e, i) => [e.id, i]));
    items.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    if (entries.length && !items.length) throw new Error(tx('Не удалось скачать ни одного плагина'));
    const packs = (Array.isArray(index.packs) ? index.packs : []).filter(validPack).slice(0, 20);
    cache = { url, items, packs };
    const owned = readOwned();
    return { ok: true, items, packs: packs.map((p) => ({ ...p, state: packState(p, owned) })) };
  } catch (e) {
    const msg = e instanceof Error ? (e.name === 'AbortError' ? tx('Сервер не ответил вовремя') : e.message) : String(e);
    return { ok: false, items: [], error: msg };
  }
}

/** Записать шейдер в папку плагинов (поверх старой версии с тем же именем). */
function writePlugin(kind: PluginKind, fileName: string, src: string): string {
  if (kind === 'template') {
    // шаблон из сети: только настоящий шаблон и только со своим id (иначе заменил бы чужой)
    const t = JSON.parse(src) as unknown;
    if (!isTemplate(t) || t.id !== workshopTemplateId(fileName)) throw new Error(tx('шаблон в непонятном формате'));
  } else ensurePluginDirs();
  const f = localFile(kind, fileName);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, src);
  return f;
}
/** Удалить шаблон, поставленный из Мастерской. */
export function removeWorkshopTemplate(fileName: string): boolean {
  try { fs.rmSync(localFile('template', fileName), { force: true }); return true; } catch { return false; }
}

/** Поставить плагины из каталога по id (из уже скачанного каталога — с проверкой SHA-256). */
export async function installFromCatalog(ids: string[]): Promise<InstallResult> {
  const res: InstallResult = { ok: true, installed: [], errors: [] };
  if (!cache || cache.url !== catalogUrl()) await loadCatalog();
  for (const id of ids) {
    const it = cache?.items.find((x) => x.id === id);
    if (!it) { res.errors.push(tx('{0}: нет в каталоге', id)); continue; }
    if (sha256(Buffer.from(it.src, 'utf8')) !== it.sha256) { res.errors.push(tx('{0}: файл повреждён', it.name)); continue; }
    try {
      writePlugin(it.kind, it.file.split('/')[1], it.src);
      it.state = 'installed';
      res.installed.push({ kind: it.kind, file: it.file.split('/')[1], name: it.name });
    } catch (e) { res.errors.push(`${it.name}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  res.ok = res.errors.length === 0;
  return res;
}

/** Расшифровать и поставить пак ключом; null — ключ не от этого пака. */
async function installPack(e: PackEntry, key: Uint8Array, base: string): Promise<PackResult | null> {
  const text = await fetchText(base + e.file, MAX_PACK_BYTES, 60_000);
  if (sha256(Buffer.from(text, 'utf8')) !== e.sha256) return { ok: false, installed: [], errors: [tx('{0}: файл повреждён', e.name)], error: 'net' };
  const p = openPack(text, e.id, key);
  if (!p) return null;
  const res: PackResult = { ok: true, installed: [], errors: [], pack: e.name };
  for (const it of p.items) {
    try {
      if (it.kind !== 'template' && (kindOfSource(it.src) !== it.kind || Buffer.byteLength(it.src) > MAX_PLUGIN_BYTES)) throw new Error(tx('не шейдер Kadro'));
      writePlugin(it.kind, it.file, it.src);
      res.installed.push({ kind: it.kind, file: it.file, name: it.kind === 'template' ? (JSON.parse(it.src) as { name: string }).name : parseGlsl(it.src).name ?? it.file });
    } catch (err) { res.errors.push(`${it.file}: ${err instanceof Error ? err.message : String(err)}`); }
  }
  res.ok = res.errors.length === 0;
  const owned = readOwned();
  owned[e.id] = { key: Buffer.from(key).toString('base64'), sha256: e.sha256 };
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(packsFile(), JSON.stringify(owned, null, 2));
  return res;
}

/** Ввели код покупки: найти его пак, расшифровать и поставить всё содержимое. */
export async function activatePack(code: string): Promise<PackResult> {
  const key = codeToKey(code);
  if (!key) return { ok: false, installed: [], errors: [], error: 'format' };
  if (key === 'typo') return { ok: false, installed: [], errors: [], error: 'typo' };
  try {
    if (!cache || cache.url !== catalogUrl()) await loadCatalog();
    const url = catalogUrl();
    const base = url.slice(0, url.lastIndexOf('/') + 1);
    for (const e of cache?.packs ?? []) {
      const r = await installPack(e, key, base);
      if (r) return r;
    }
    return { ok: false, installed: [], errors: [], error: 'nomatch' };
  } catch (e) {
    return { ok: false, installed: [], errors: [], error: 'net', message: e instanceof Error ? e.message : String(e) };
  }
}

/** Обновить купленный пак до новой версии (ключ уже сохранён). */
export async function refreshPack(id: string): Promise<PackResult> {
  const o = readOwned()[id];
  if (!o) return { ok: false, installed: [], errors: [], error: 'nomatch' };
  try {
    if (!cache || cache.url !== catalogUrl()) await loadCatalog();
    const e = cache?.packs.find((x) => x.id === id);
    if (!e) return { ok: false, installed: [], errors: [], error: 'nomatch' };
    const url = catalogUrl();
    return (await installPack(e, new Uint8Array(Buffer.from(o.key, 'base64')), url.slice(0, url.lastIndexOf('/') + 1))) ?? { ok: false, installed: [], errors: [], error: 'nomatch' };
  } catch (e) {
    return { ok: false, installed: [], errors: [], error: 'net', message: e instanceof Error ? e.message : String(e) };
  }
}

/** Поставить файлы .glsl с диска (перетащили в окно или выбрали): переход или эффект — по тексту. */
export function installFiles(paths: string[]): InstallResult {
  const res: InstallResult = { ok: true, installed: [], errors: [] };
  for (const p of paths) {
    const base = path.basename(p);
    try {
      if (!/\.(glsl|frag)$/i.test(base)) { res.errors.push(tx('{0}: это не шейдер .glsl', base)); continue; }
      if (fs.statSync(p).size > MAX_PLUGIN_BYTES) { res.errors.push(tx('{0}: файл больше 256 КБ', base)); continue; }
      const src = fs.readFileSync(p, 'utf8');
      const kind = kindOfSource(src);
      if (!kind) { res.errors.push(tx('{0}: нет функции vec4 transition(vec2 uv) или vec4 effect(vec2 uv)', base)); continue; }
      const name = safePluginFile(base);
      if (!name) { res.errors.push(tx('{0}: неподходящее имя файла', base)); continue; }
      writePlugin(kind, name, src);
      res.installed.push({ kind, file: name, name: parseGlsl(src).name ?? name.replace(/\.glsl$/, '') });
    } catch (e) { res.errors.push(`${base}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  res.ok = res.errors.length === 0;
  return res;
}

/** Удалить плагин: только файл внутри папки плагинов; в Корзину, если получится. */
export async function removePlugin(file: string): Promise<boolean> {
  const root = path.resolve(pluginsDir());
  const f = path.resolve(file);
  const rel = path.relative(root, f);
  if (rel.startsWith('..') || path.isAbsolute(rel) || !/^(transitions|effects)[\\/][^\\/]+\.(glsl|frag)$/i.test(rel)) return false;
  if (!fs.existsSync(f)) return false;
  try { await shell.trashItem(f); } catch { fs.rmSync(f, { force: true }); }
  return !fs.existsSync(f);
}
