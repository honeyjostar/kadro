import { describe, expect, it } from 'vitest';
import { appImageEntry, execArg } from '../../src/shared/linuxDesktop';

describe('ярлык AppImage в меню Linux', () => {
  it('путь в Exec: без пробелов — как есть, с пробелами и спецсимволами — в кавычках с экранированием', () => {
    expect(execArg('/home/a/Apps/Kadro-x86_64.AppImage')).toBe('/home/a/Apps/Kadro-x86_64.AppImage');
    expect(execArg('/home/a/Мои программы/Kadro.AppImage')).toBe('"/home/a/Мои программы/Kadro.AppImage"');
    expect(execArg('/home/a/$x "q"/K.AppImage')).toBe('"/home/a/\\$x \\"q\\"/K.AppImage"');
  });
  it('ярлык: имя, запуск с файлами, значок, класс окна для панели задач, видео и звук в «Открыть с помощью»', () => {
    const e = appImageEntry('/home/a/Мои программы/Kadro.AppImage', '/home/a/.local/share/icons/kadro.png');
    expect(e.startsWith('[Desktop Entry]\n')).toBe(true);
    expect(e).toContain('\nExec="/home/a/Мои программы/Kadro.AppImage" %F\n');
    expect(e).toContain('\nTryExec=/home/a/Мои программы/Kadro.AppImage\n');
    expect(e).toContain('\nIcon=/home/a/.local/share/icons/kadro.png\n');
    expect(e).toContain('\nStartupWMClass=Kadro\n');
    expect(e).toMatch(/\nMimeType=video\/mp4;.*audio\/flac;\n/);
  });
});
