import { describe, expect, it } from 'vitest';
import { openPack, sealPack, newPackKey } from '../../src/main/packCrypto';
import { codeToKey, keyToCode, validPack, validPayload, type PackEntry } from '../../src/shared/packs';

const SHADER = '// Name: Шторка\nvec4 transition(vec2 uv) { return uv.x < progress ? getToColor(uv) : getFromColor(uv); }\n';
const entry = (x: Partial<PackEntry> = {}): PackEntry => ({
  id: 'blocks', name: 'Блочный пак', price: '99 ₽', buy: 'https://t.me/kadroOffical', file: 'packs/blocks.kpack',
  sha256: 'a'.repeat(64), size: 1000, items: [{ kind: 'transition', name: 'Шторка' }], ...x,
});

describe('код покупки', () => {
  it('ключ → код → тот же ключ; вид KP-XXXXX-XXXXX-XXXXX-XXXXX-XXXXXXX', () => {
    for (let i = 0; i < 50; i++) {
      const key = newPackKey();
      const code = keyToCode(key);
      expect(code).toMatch(/^KP-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{7}$/);
      expect(codeToKey(code)).toEqual(key);
      // строчными, без дефисов, с пробелами и без «KP-» — тоже код
      expect(codeToKey(`  ${code.toLowerCase().replace(/-/g, ' ')} `)).toEqual(key);
      expect(codeToKey(code.slice(3).replace(/-/g, ''))).toEqual(key);
    }
  });

  it('опечатка ловится проверочным знаком; чужой текст — не код', () => {
    const code = keyToCode(newPackKey());
    const last = code.at(-1)!;
    const typo = code.slice(0, -2) + (code.at(-2) === 'A' ? 'B' : 'A') + last;
    expect(codeToKey(typo)).toBe('typo');
    expect(codeToKey('KADRO-ABCDE2')).toBeNull();
    expect(codeToKey('привет')).toBeNull();
    expect(codeToKey('')).toBeNull();
  });
});

describe('шифрование пака', () => {
  it('своим ключом открывается, чужим — нет; код одного пака не открывает другой', () => {
    const key = newPackKey();
    const sealed = sealPack({ id: 'blocks', items: [{ kind: 'transition', file: 'curtain.glsl', src: SHADER }] }, key);
    expect(sealed).not.toContain('getToColor'); // содержимого в открытом виде нет
    expect(openPack(sealed, 'blocks', key)?.items[0].src).toBe(SHADER);
    expect(openPack(sealed, 'blocks', newPackKey())).toBeNull();
    expect(openPack(sealed, 'anime', key)).toBeNull();
    expect(openPack(sealed.replace(/"data":"(.)/, '"data":"A'), 'blocks', key)).toBeNull();
    expect(openPack('не json', 'blocks', key)).toBeNull();
  });

  it('внутри пака — только известные виды и безопасные имена файлов', () => {
    expect(validPayload({ id: 'b', items: [{ kind: 'transition', file: 'x.glsl', src: '' }] }, 'b')).toBe(true);
    expect(validPayload({ id: 'b', items: [{ kind: 'transition', file: '../x.glsl', src: '' }] }, 'b')).toBe(false);
    expect(validPayload({ id: 'b', items: [{ kind: 'template', file: 'x.glsl', src: '' }] }, 'b')).toBe(false);
    expect(validPayload({ id: 'b', items: [{ kind: 'exe', file: 'x.glsl', src: '' }] }, 'b')).toBe(false);
    expect(validPayload({ id: 'a', items: [{ kind: 'effect', file: 'x.glsl', src: '' }] }, 'b')).toBe(false);
  });
});

describe('запись пака в каталоге', () => {
  it('проверяется перед показом', () => {
    expect(validPack(entry())).toBe(true);
    expect(validPack(entry({ buy: 'http://evil' }))).toBe(false);
    expect(validPack(entry({ file: 'packs/other.kpack' }))).toBe(false);
    expect(validPack(entry({ id: '../x' }))).toBe(false);
    expect(validPack(entry({ price: 'x'.repeat(30) }))).toBe(false);
    expect(validPack(entry({ items: [] }))).toBe(false);
    expect(validPack(entry({ size: 10 * 1024 * 1024 }))).toBe(false);
  });
});
