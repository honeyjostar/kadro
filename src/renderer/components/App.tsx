import { tx } from '../../shared/i18n';
import { SysMon } from './SysMon';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { deleteSelection, dropOnHome, dropPaths, importSubtitles, duplicateSelection, openFiles, reportMissing, saveProject, splitAtPlayhead, trimAtPlayhead, jumpEdit, pickAndImport, groupSelection, addMarkerAtPlayhead, jumpMarker, copyClipAttrs, openPasteAttrs, ungroupSelection, saveFrame, shuttle, snapshotNow, stepPlaySpeed } from '../actions';
import { SNAPSHOT_EVERY_MS } from '../../shared/versions';
import { VersionsDialog } from './History';
import { applyInstallerAbout } from '../about';
import { api, getState, useStore } from '../store';
import { Home } from './Home';
import { Model3DDialog } from './Objects3D';
import { SourceView } from './SourceView';
import { setSfxFiles } from '../../shared/sfx';
import { BugDialog } from './BugDialog';
import { PluginCatalog, reportInstall } from './PluginCatalog';
import { UpdateCard, useUpdateFeed } from './Update';
import { TextEditPanel } from './TextEditPanel';
import { Inspector } from './Inspector';
import { LeftPanel, Rail } from './LeftPanel';
import { useWorkspaceStyle, WorkspaceHandle } from './WorkspaceLayout';
import { SimpleFlow } from './SimpleFlow';
import { Jobs, Toasts, IntroOffer } from './Overlays';
import { Tour } from './Tour';
import { Player, togglePlayerFullscreen } from './Player';
import { Timeline } from './Timeline';
import { TopBar } from './TopBar';
import { projectDuration } from '../../shared/timeline';
import { initFonts, reportFontInstall } from '../userFonts';

// Окна, которые открывают не каждый раз, грузятся отдельно от главного экрана: Kadro показывает таймлайн раньше,
// а сами окна подтягиваются в свободную минуту после запуска (к первому щелчку уже готовы). У каждого окна свой
// Suspense: пока одно грузится, уже открытые (главный экран, настройки) не мигают.
const LAZY = {
  ExportDialog: () => import('./ExportDialog').then((m) => ({ default: m.ExportDialog })),
  Welcome: () => import('./Welcome').then((m) => ({ default: m.Welcome })),
  AutoEditDialog: () => import('./AutoEdit').then((m) => ({ default: m.AutoEditDialog })),
  RecutDialog: () => import('./RecutDialog').then((m) => ({ default: m.RecutDialog })),
  SettingsDialog: () => import('./Settings').then((m) => ({ default: m.SettingsDialog })),
  ScriptDialog: () => import('./ScriptDialog').then((m) => ({ default: m.ScriptDialog })),
  ShortsDialog: () => import('./ShortsDialog').then((m) => ({ default: m.ShortsDialog })),
  PasteAttrsDialog: () => import('./PasteAttrs').then((m) => ({ default: m.PasteAttrsDialog })),
  ShortcutsDialog: () => import('./Shortcuts').then((m) => ({ default: m.ShortcutsDialog })),
  ChromaPaintDialog: () => import('./ChromaPaint').then((m) => ({ default: m.ChromaPaintDialog })),
  RefEditDialog: () => import('./RefEdit').then((m) => ({ default: m.RefEditDialog })),
  SearchDialog: () => import('./Search').then((m) => ({ default: m.SearchDialog })),
  CoverDialog: () => import('./CoverDialog').then((m) => ({ default: m.CoverDialog })),
  ScreenRecDialog: () => import('./ScreenRecDialog').then((m) => ({ default: m.ScreenRecDialog })),
  ReachDialog: () => import('./ReachDialog').then((m) => ({ default: m.ReachDialog })),
  PublishDialog: () => import('./PublishDialog').then((m) => ({ default: m.PublishDialog })),
};
const ExportDialog = lazy(LAZY.ExportDialog);
const Welcome = lazy(LAZY.Welcome);
const AutoEditDialog = lazy(LAZY.AutoEditDialog);
const RecutDialog = lazy(LAZY.RecutDialog);
const SettingsDialog = lazy(LAZY.SettingsDialog);
const ScriptDialog = lazy(LAZY.ScriptDialog);
const ShortsDialog = lazy(LAZY.ShortsDialog);
const PasteAttrsDialog = lazy(LAZY.PasteAttrsDialog);
const ShortcutsDialog = lazy(LAZY.ShortcutsDialog);
const ChromaPaintDialog = lazy(LAZY.ChromaPaintDialog);
const RefEditDialog = lazy(LAZY.RefEditDialog);
const SearchDialog = lazy(LAZY.SearchDialog);
const CoverDialog = lazy(LAZY.CoverDialog);
const ScreenRecDialog = lazy(LAZY.ScreenRecDialog);
const ReachDialog = lazy(LAZY.ReachDialog);
const PublishDialog = lazy(LAZY.PublishDialog);

/** Высота таймлайна в режиме «Большой плеер»: вертикальному видео нужна высота, а не ширина. */
const WIDE_TL = 210;

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  const tag = t.tagName;
  return tag === 'TEXTAREA' || (tag === 'INPUT' && !['range', 'checkbox', 'color', 'button'].includes((t as HTMLInputElement).type)) || tag === 'SELECT' || t.isContentEditable;
}

export function App() {
  const tlHeight = useStore((s) => s.tlHeight);
  const exportOpen = useStore((s) => s.exportOpen);
  const home = useStore((s) => s.home);
  const [welcome, setWelcome] = useState(() => !!api.welcome);
  // ответы «О тебе» из установщика — один раз: новичку простой режим, формат по тому, что монтирует
  useState(() => { applyInstallerAbout(); return 0; });
  const m3d = useStore((s) => s.model3dEdit);
  const autoOpen = useStore((s) => s.autoOpen);
  const recutOpen = useStore((s) => s.recutOpen);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const sourceView = useStore((s) => s.sourceView);
  const scriptOpen = useStore((s) => s.scriptOpen);
  const shortsOpen = useStore((s) => s.shortsOpen);
  const bugOpen = useStore((s) => s.bugOpen);
  const catalogOpen = useStore((s) => s.pluginCatalogOpen);
  const lowEnd = useStore((s) => s.lowEnd);
  const profile = useStore((s) => s.budget.profile);
  const busy = useStore((s) => s.playing || !!s.recording || Object.keys(s.jobs).some((id) => !id.startsWith('import_')));
  useEffect(() => { api.editingLoad(profile, busy); }, [profile, busy]);
  // задачи из Telegram-бота (монтаж с телефона)
  useEffect(() => {
    let off: (() => void) | undefined;
    void import('../tgTasks').then((m) => { off = m.initTgTasks(); });
    return () => off?.();
  }, []);
  // «Режим для слабого ПК» — классом на всём окне (и на главном экране, и в окнах поверх)
  useEffect(() => { document.documentElement.classList.toggle('low-end', lowEnd); }, [lowEnd]);
  useUpdateFeed();
  // окна — заранее, когда главный экран уже показан и Kadro свободен
  useEffect(() => {
    const id = window.setTimeout(() => { for (const load of Object.values(LAZY)) void load().catch(() => undefined); }, 1500);
    return () => window.clearTimeout(id);
  }, []);
  useEffect(initFonts, []);
  const pasteOpen = useStore((s) => s.pasteOpen);
  const copiedAttrs = useStore((s) => s.copiedAttrs);
  const chromaPaintClip = useStore((s) => s.chromaPaintClip);
  const refOpen = useStore((s) => s.refOpen);
  const keysOpen = useStore((s) => s.keysOpen);
  const searchOpen = useStore((s) => s.searchOpen);
  const coverOpen = useStore((s) => s.coverOpen);
  const reachOpen = useStore((s) => s.reachOpen);
  const publishOpen = useStore((s) => s.publishOpen);
  const versionsOpen = useStore((s) => s.versionsOpen);
  const screenRecOpen = useStore((s) => s.screenRecOpen);
  const textEdit = useStore((s) => s.textEditOpen);
  const wide = useStore((s) => s.wide);
  const simple = useStore((s) => s.uiMode === 'simple');
  const workspace = useWorkspaceStyle(textEdit);
  const hasSel = useStore((s) => s.selection.length > 0);
  const loaded = useRef(false);

  // восстановление последнего проекта, обновления файлов из главного процесса
  useEffect(() => {
    const off = api.onAssetUpdate((id, patch) => getState().patchAsset(id, patch));
    api.loadLast().then((r) => {
      if (r?.project?.tracks) { getState().replace(r.project, r.path); reportMissing(r.project); }
      loaded.current = true;
    }).catch(() => { loaded.current = true; });
    // главный экран при запуске (можно выключить на нём самом)
    void api.rewards().then((r) => getState().setRewards(r)).catch(() => undefined);
    // слабый компьютер — «Режим для слабого ПК» (если в настройках «Авто»); один раз скажем, что включили
    void api.hardwareBasic().then((hw) => {
      getState().setEditingHardware(hw);
      let told = false;
      try { told = localStorage.getItem('kadro.lowEndTold') === '1'; } catch { /* без хранилища */ }
      if (getState().lowEnd && getState().perfMode === 'auto' && !told) {
        setTimeout(() => {
          if (!getState().lowEnd || getState().perfMode !== 'auto') return;
          try { localStorage.setItem('kadro.lowEndTold', '1'); } catch { /* без хранилища */ }
          getState().toast(tx('Режим для слабого ПК включён автоматически. Изменить его можно в настройках производительности. Качество экспорта сохранится.'), 'info');
        }, 4000);
      }
    }).catch(() => undefined);
    api.homeInfo().then((i) => { getState().setDemo(i.demo); setSfxFiles(i.demo.sfx); (window as unknown as { __kadroEngine?: { setProject(p: unknown): void } }).__kadroEngine?.setProject(getState().project); if (i.autoOpen) getState().setHome(true); }).catch(() => undefined);
    return off;
  }, []);

  // автосохранение и заголовок окна
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let since = 0; // когда появились несохранённые изменения
    // версии проекта: первая — через минуту правок, дальше — раз в 5 минут, пока идут правки
    let lastSnap = Date.now() - SNAPSHOT_EVERY_MS + 60_000;
    const save = () => {
      since = 0;
      api.autosave(getState().project, getState().projectPath);
      if (Date.now() - lastSnap > SNAPSHOT_EVERY_MS) { lastSnap = Date.now(); void snapshotNow(); }
    };
    const unsub = useStore.subscribe((s, prev) => {
      if (s.project !== prev.project || s.projectPath !== prev.projectPath || s.dirty !== prev.dirty) {
        api.setTitle(`${s.project.name}${s.dirty ? ' •' : ''} — Kadro`);
      }
      if (s.project === prev.project || !loaded.current) return;
      clearTimeout(timer);
      // через 1,2 с после последней правки, но не реже раза в 3 с: пока в фоне идут миниатюры и прокси,
      // проект меняется постоянно — без этого черновик не сохранялся бы, пока они не доделаются
      const now = Date.now();
      if (!since) since = now;
      if (now - since > 3000) { save(); return; }
      timer = setTimeout(save, 1200);
    });
    // закрыли окно раньше, чем сработал таймер, — сохраняем сразу
    const onClose = () => {
      if (!since) return;
      clearTimeout(timer);
      since = 0;
      api.autosaveNow(getState().project, getState().projectPath);
    };
    window.addEventListener('beforeunload', onClose);
    return () => { unsub(); clearTimeout(timer); window.removeEventListener('beforeunload', onClose); };
  }, []);

  // горячие клавиши
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = getState();
      if (s.recutOpen || s.settingsOpen) return;
      // окно со всеми клавишами — отовсюду, и с главного экрана, и из поля ввода (F1 и Ctrl+/ текст не печатают)
      if (e.key === 'F1' || ((e.ctrlKey || e.metaKey) && e.code === 'Slash')) { e.preventDefault(); s.setKeysOpen(!s.keysOpen); return; }
      const ctrl = e.ctrlKey || e.metaKey;
      // поиск по всему — Ctrl+K в любой раскладке, и из поля ввода тоже
      // клавиши Premiere Pro: Ctrl+K — разрезать (Add Edit), поиск — Ctrl+F
      const prem = s.keymap === 'premiere';
      if (ctrl && !e.shiftKey && !e.altKey && e.code === (prem ? 'KeyF' : 'KeyK') && !s.home) { e.preventDefault(); s.setSearchOpen(!s.searchOpen); return; }
      if (isTyping(e)) return;
      if (s.home || s.searchOpen) return;
      const fps = s.project.settings.fps;
      const k = e.key.toLowerCase();
      if (e.code === 'Space') { e.preventDefault(); s.setPlaying(!s.playing); return; }
      // J / K / L — назад, пауза, вперёд (повторное нажатие — быстрее); по коду клавиши — в любой раскладке
      if (!ctrl && !e.altKey && !e.shiftKey && (e.code === 'KeyJ' || e.code === 'KeyK' || e.code === 'KeyL')) {
        e.preventDefault();
        shuttle(e.code === 'KeyL' ? 1 : e.code === 'KeyJ' ? -1 : 0);
        return;
      }
      // Shift+< / Shift+> — пуск медленнее / быстрее (как в YouTube)
      if (!ctrl && !e.altKey && e.shiftKey && (e.code === 'Comma' || e.code === 'Period')) { e.preventDefault(); stepPlaySpeed(e.code === 'Period' ? 1 : -1); return; }
      if (!ctrl && e.shiftKey && e.code === 'KeyE') { e.preventDefault(); void saveFrame(); return; }
      // F — плеер на весь экран, Ctrl+\\ — спрятать или показать боковые панели
      if (!ctrl && !e.altKey && !e.shiftKey && e.code === 'KeyF') { e.preventDefault(); togglePlayerFullscreen(); return; }
      // O — выделить объект на видео
      if (!ctrl && !e.altKey && !e.shiftKey && e.code === 'KeyO') { e.preventDefault(); if (projectDuration(s.project) > 0) s.setObjTool(!s.objTool); return; }
      if (ctrl && e.code === 'Backslash') { e.preventDefault(); s.setWide(!s.wide); return; }
      if (ctrl && (k === 'z' || k === 'я') && !e.shiftKey) { e.preventDefault(); s.undo(); return; }
      if (ctrl && ((k === 'z' || k === 'я') && e.shiftKey || k === 'y' || k === 'н')) { e.preventDefault(); s.redo(); return; }
      if (ctrl && (k === 's' || k === 'ы')) { e.preventDefault(); void saveProject(e.shiftKey); return; }
      if (ctrl && (k === 'e' || k === 'у')) { e.preventDefault(); s.setExportOpen(true); return; }
      // параметры клипа: Ctrl+Shift+C — скопировать, Ctrl+Shift+V — вставить (по клавише — в любой раскладке)
      if (ctrl && e.shiftKey && e.code === 'KeyC') { e.preventDefault(); copyClipAttrs(); return; }
      if (ctrl && e.shiftKey && e.code === 'KeyV') { e.preventDefault(); openPasteAttrs(); return; }
      if (ctrl && (k === 'd' || k === 'в')) { e.preventDefault(); duplicateSelection(); return; }
      if (ctrl && (k === 'b' || k === 'и')) { e.preventDefault(); splitAtPlayhead(); return; }
      if (prem && ctrl && !e.shiftKey && e.code === 'KeyK') { e.preventDefault(); splitAtPlayhead(); return; }
      // как в CapCut и Premiere: Q / W — убрать кусок до / после курсора, ↑ / ↓ — к склейкам, Ctrl+I — добавить файлы
      if (!ctrl && !e.altKey && !e.shiftKey && (e.code === 'KeyQ' || e.code === 'KeyW')) { e.preventDefault(); trimAtPlayhead(e.code === 'KeyQ' ? 'left' : 'right'); return; }
      if (!ctrl && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); jumpEdit(e.key === 'ArrowUp' ? -1 : 1); return; }
      if (ctrl && !e.shiftKey && e.code === 'KeyI') { e.preventDefault(); void pickAndImport(); return; }
      if (ctrl && (k === 'a' || k === 'ф')) { e.preventDefault(); s.select(s.project.tracks.flatMap((t) => t.clips.map((c) => c.id))); return; }
      if (ctrl && (k === 'g' || k === 'п')) { e.preventDefault(); if (e.shiftKey) ungroupSelection(); else void groupSelection(); return; }
      if (!ctrl && (k === 's' || k === 'ы')) { e.preventDefault(); splitAtPlayhead(); return; }
      // маркеры: M — поставить, Shift+M — к следующему, Ctrl+Shift+M — к предыдущему
      if (k === 'm' || k === 'ь' || e.code === 'KeyM') {
        e.preventDefault();
        if (ctrl && e.shiftKey) jumpMarker(-1); else if (e.shiftKey) jumpMarker(1); else if (!ctrl) addMarkerAtPlayhead();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelection(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); s.setPlaying(false); s.setPlayhead(Math.max(0, s.playhead - (e.shiftKey ? 1 : 1 / fps))); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); s.setPlaying(false); s.setPlayhead(Math.min(projectDuration(s.project), s.playhead + (e.shiftKey ? 1 : 1 / fps))); return; }
      if (e.key === 'Home') { s.setPlayhead(0); return; }
      if (e.key === 'End') { s.setPlayhead(projectDuration(s.project)); return; }
      if (e.key === 'Escape') { s.select([]); return; }
      if (e.key === '+' || e.key === '=') { e.preventDefault(); s.setZoom(s.pxPerSec * 1.25); return; }
      if (e.key === '-') { e.preventDefault(); s.setZoom(s.pxPerSec / 1.25); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // файлы, брошенные в окно
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      if (getState().recutOpen) return;
      let paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean);
      // шейдеры .glsl — это плагины: ставим в папку плагинов
      const shaders = paths.filter((p) => /\.(glsl|frag)$/i.test(p));
      if (shaders.length) { void api.installPluginFiles(shaders).then(reportInstall); paths = paths.filter((p) => !shaders.includes(p)); }
      // шрифты — ставим в «Мои шрифты»
      const fonts = paths.filter((p) => /\.(ttf|otf|ttc|otc|woff2?)$/i.test(p));
      if (fonts.length) { void api.installFonts(fonts).then(reportFontInstall); paths = paths.filter((p) => !fonts.includes(p)); }
      // субтитры .srt/.vtt — дорожкой субтитров в открытый проект
      const subs = paths.filter((p) => /\.(srt|vtt)$/i.test(p));
      if (subs.length) {
        paths = paths.filter((p) => !subs.includes(p));
        if (getState().home && !paths.length) getState().toast(tx('Субтитры встают в проект: открой или создай проект и перетащи файл ещё раз'));
        else if (!getState().home) void importSubtitles(subs[subs.length - 1]);
      }
      if (!paths.length) return;
      // на главный экран — новым проектом (текущий не трогаем), в редактор — в текущий; субтитры — уже в новый проект
      if (getState().home) { void dropOnHome(paths).then(() => { if (subs.length && !getState().home) void importSubtitles(subs[subs.length - 1]); }); return; }
      void dropPaths(paths);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    // Kadro открыли с файлом («Открыть с помощью», двойной щелчок по проекту) или передали файл уже запущенному
    void api.pendingFiles().then((files) => { if (files.length) void openFiles(files, { fresh: true }); });
    const offOpen = api.onOpenFiles((files) => void openFiles(files, { fresh: getState().home }));
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); offOpen(); };
  }, []);

  const onSplitter = (e: React.MouseEvent) => {
    const startY = e.clientY;
    const startH = getState().tlHeight;
    const move = (ev: MouseEvent) => getState().setTlHeight(startH - (ev.clientY - startY));
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  return (
    <div className={workspace.tinted ? 'app ws-tinted' : 'app'} style={{ ...workspace.style, ['--tl-h' as string]: `min(${wide ? Math.min(tlHeight, WIDE_TL) : tlHeight}px, max(180px, 100vh - 322px))` }}>
      <TopBar />
      <div className={`workspace ${wide ? 'wide' : ''} ${textEdit && !wide ? 'textedit-on' : ''} ${simple ? `simple ${hasSel ? '' : 'nosel'}` : ''} ${workspace.compact ? 'ws-compact' : ''} ${workspace.icons ? 'ws-icons' : ''}`} data-testid="workspace">
        {/* простой режим: вместо вкладок — 4 шага, панель свойств — только у выделенного клипа */}
        {!simple && <Rail />}
        {!wide && (textEdit ? <TextEditPanel /> : simple ? <SimpleFlow /> : <LeftPanel />)}
        <Player />
        {!wide && (!simple || hasSel) && <Inspector />}
        {!simple && !wide && !textEdit && <WorkspaceHandle side="left" />}
        {!simple && !wide && <WorkspaceHandle side="right" />}
      </div>
      <div className="splitter" onMouseDown={onSplitter} onDoubleClick={() => getState().setTlHeight(300)}
        title={tx('Потяни, чтобы изменить высоту таймлайна')} />
      <Timeline />
      {exportOpen && <Suspense fallback={null}><ExportDialog /></Suspense>}
      {home && <Home />}
      {m3d && <Model3DDialog key={`${m3d.init.source}-${m3d.clipId ?? ''}`} />}
      {autoOpen && <Suspense fallback={null}><AutoEditDialog /></Suspense>}
      {recutOpen && <Suspense fallback={null}><RecutDialog /></Suspense>}
      {settingsOpen && <Suspense fallback={null}><SettingsDialog /></Suspense>}
      {sourceView && <SourceView />}
      {scriptOpen && <Suspense fallback={null}><ScriptDialog /></Suspense>}
      {shortsOpen && <Suspense fallback={null}><ShortsDialog /></Suspense>}
      {catalogOpen && <PluginCatalog />}
      {pasteOpen && copiedAttrs && <Suspense fallback={null}><PasteAttrsDialog attrs={copiedAttrs} /></Suspense>}
      {keysOpen && <Suspense fallback={null}><ShortcutsDialog /></Suspense>}
      <SysMon />
      {searchOpen && <Suspense fallback={null}><SearchDialog /></Suspense>}
      {coverOpen && <Suspense fallback={null}><CoverDialog /></Suspense>}
      {reachOpen && <Suspense fallback={null}><ReachDialog /></Suspense>}
      {publishOpen && <Suspense fallback={null}><PublishDialog /></Suspense>}
      {versionsOpen && <VersionsDialog />}
      {screenRecOpen && <Suspense fallback={null}><ScreenRecDialog /></Suspense>}
      {chromaPaintClip && <Suspense fallback={null}><ChromaPaintDialog key={chromaPaintClip} clipId={chromaPaintClip} /></Suspense>}
      {refOpen && <Suspense fallback={null}><RefEditDialog /></Suspense>}
      {bugOpen && <BugDialog initial={bugOpen.what} onClose={() => getState().setBugOpen(null)} />}
      {welcome && <Suspense fallback={null}><Welcome onDone={() => setWelcome(false)} /></Suspense>}
      <UpdateCard />
      <Jobs />
      <Toasts />
      <IntroOffer />
      <Tour />
    </div>
  );
}
