// AppImage в меню приложений: при запуске кладём ярлык и значок в ~/.local/share (или обновляем путь к файлу).
// Kadro из .deb уже в меню — тогда второй ярлык не нужен.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appImageEntry } from '../shared/linuxDesktop';

export function integrateAppImage(iconSrc: string, log: (...a: unknown[]) => void): void {
  const img = process.env.APPIMAGE;
  if (process.platform !== 'linux' || !img || process.env.KADRO_NO_DESKTOP_ENTRY === '1') return;
  if (fs.existsSync('/usr/share/applications/kadro.desktop')) return;
  try {
    const home = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
    const icon = path.join(home, 'icons', 'hicolor', '256x256', 'apps', 'kadro-appimage.png');
    const file = path.join(home, 'applications', 'kadro-appimage.desktop');
    fs.mkdirSync(path.dirname(icon), { recursive: true });
    if (fs.existsSync(iconSrc) && (!fs.existsSync(icon) || !fs.readFileSync(icon).equals(fs.readFileSync(iconSrc)))) fs.copyFileSync(iconSrc, icon);
    const text = appImageEntry(img, icon);
    let old = '';
    try { old = fs.readFileSync(file, 'utf8'); } catch { /* ещё нет */ }
    if (old === text) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, { mode: 0o755 });
    log('appimage: menu entry', file);
  } catch (e) {
    log('appimage: menu entry failed', e);
  }
}
