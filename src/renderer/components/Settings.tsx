// Окно «Настройки»: тема, цвет акцента, значок программы (окно и ярлыки Windows), размер интерфейса,
// своё оформление (custom.css и theme.json в папке данных — подхватываются на лету), качество превью и кэш.
import { previewLimits } from '../../shared/performance';
import { LANGS_UI, pluralForm, tx, uiLang, uiLocale } from '../../shared/i18n';
import { txj } from '../txj';
import { AudioLines, BookOpen, Copy, Lock, Star, Compass, GraduationCap, Brain, Bug, Send, CheckCircle2, Cpu, Download, Globe, FileUp, FolderOpen, HardDrive, ImagePlus, LayoutGrid, Puzzle, Languages, RefreshCw, Settings as Gear, Trash2, TriangleAlert, X, XCircle } from 'lucide-react';
import { encoderLabel, encoderName, reasonText, type GpuVendor, type HwInfo } from '../../shared/hw';
import { glPluginErrors, glPlugins, useGlCatalog } from '../glRegistry';
import { useEffect, useState } from 'react';
import { ACCENTS, APP_ICONS, UI_SCALES, type Appearance } from '../../shared/appearance';
import { collectPaths, fmtBytes, type CacheInfo } from '../../shared/cache';
import { api, getState, useStore } from '../store';
import { Progress, Seg, systemThemeLabel, Toggle } from './controls';
import { DUCK_LEVELS, duckNow, setDuck, type DuckSettings } from '../../shared/duck';
import { startTour } from './Tour';
import { LogoMark } from './Home';
import { reportInstall } from './PluginCatalog';
import { rewardsOpen, showCode } from '../../shared/rewards';
import { ensureModel, ensureVoice, importModelFile, modelInBrowser } from '../actions';
import type { ModelInfo, VoiceInfo } from '../../shared/ipc';
import type { TgState } from '../../shared/tgbot';
import { gpuSpeedup, gpuWins, type AsrDeviceInfo, type AsrDevicePref } from '../../shared/asrDevice';
import { TELEGRAM_CHANNEL } from '../../shared/links';
import { UpdateSection } from './Update';
import { SettingsJump, WorkspaceSettings } from './WorkspaceSettings';

export function SettingsDialog() {
  const a = useStore((s) => s.appearance);
  const themePref = useStore((s) => s.themePref);
  const defaultFormat = useStore((s) => s.defaultFormat);
  const custom = useStore((s) => s.customStatus);
  const previewQuality = useStore((s) => s.previewQuality);
  const lightCopy = useStore((s) => s.lightCopy);
  const [note, setNote] = useState('');
  const [langNote, setLangNote] = useState(false);
  const [dir, setDir] = useState(custom?.dir ?? '');
  const close = () => getState().setSettingsOpen(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const set = async (patch: Partial<Appearance>) => {
    const r = await api.setAppearance(patch);
    if (r.appearance) getState().setAppearance(r.appearance);
    if (patch.icon) setNote(iconNote(r.windows, r.shortcuts));
  };
  const pickIcon = async () => {
    const r = await api.pickAppIcon();
    if (r.ok && r.appearance) { getState().setAppearance(r.appearance); setNote(iconNote(r.windows, r.shortcuts)); } else if (r.error) setNote(r.error);
  };
  const openDir = async () => setDir(await api.openCustomDir());

  return (
    <div className="modal-back" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal settings-modal" role="dialog" aria-label={tx('Настройки')} data-testid="settings">
        <div className="modal-head">
          <h3><Gear size={17} />{tx('Настройки')}</h3>
          <SettingsJump />
          <button className="icon-btn" onClick={close} title={tx('Закрыть')}><X size={17} /></button>
        </div>

        <section className="settings-sec" data-testid="lang" data-native>
          <b><Languages size={14} />{tx('Язык · Language')}</b>
          <Seg value={uiLang()} onChange={(v) => { if (v !== uiLang()) { setLangNote(true); void api.setLang(v); } }} options={LANGS_UI.map((l) => ({ value: l.id, label: l.label }))} />
          <p className="hint">{langNote ? tx('Kadro перезапустится на выбранном языке — проект сохранится.') : tx('Язык меню, подсказок и сообщений. Kadro перезапустится, проект сохранится.')}</p>
        </section>

        <section className="settings-sec">
          <b>{tx('Тема')}</b>
          <Seg value={themePref} onChange={(v) => getState().setThemePref(v)}
            options={[{ value: 'dark', label: tx('Тёмная') }, { value: 'light', label: tx('Светлая') }, { value: 'system', label: systemThemeLabel() }]} />
        </section>

        <section className="settings-sec" data-testid="format-pref">
          <b>{tx('Основной формат роликов')}</b>
          <Seg value={defaultFormat ?? '9:16'} onChange={(v) => getState().setDefaultFormat(v)}
            options={(['9:16', '16:9', '1:1', '4:5'] as const).map((v) => ({ value: v, label: v }))} />
          <p className="hint">{tx('Подсвечен на главном экране и выбран сразу в авто-ролике и ролике по сценарию.')}</p>
        </section>

        <section className="settings-sec">
          <b>{tx('Цвет акцента')}</b>
          <div className="accent-row">
            {ACCENTS.map((x) => (
              <button key={x.id} className={`accent-opt ${a.accent === x.id ? 'active' : ''}`} onClick={() => void set({ accent: x.id })} data-testid={`accent-${x.id}`}>
                <span className="accent-dot" style={{ background: x.swatch }} />{x.label}
              </button>
            ))}
          </div>
          <p className="hint">{tx('Кнопки, курсор на таймлайне, выделение и переключатели.')}</p>
        </section>

        <section className="settings-sec">
          <b>{tx('Значок программы')}</b>
          <div className="icon-row">
            {APP_ICONS.map((x) => (
              <button key={x.id} className={`icon-opt ${a.icon === x.id ? 'active' : ''}`} onClick={() => void set({ icon: x.id })} data-testid={`icon-${x.id}`}>
                <LogoMark icon={x.id} />{x.label}
              </button>
            ))}
            <button className={`icon-opt ${a.icon === 'custom' ? 'active' : ''} add`} onClick={() => void pickIcon()} data-testid="icon-custom">
              {a.icon === 'custom' ? <LogoMark icon="custom" /> : <ImagePlus size={30} />}{tx('Свой…')}</button>
          </div>
          <p className="hint">{tx('Меняется значок окна и ярлыков Kadro на рабочем столе, в меню «Пуск» и на панели задач. Свой — любая картинка PNG, JPG или ICO.')}</p>
          {note && <p className="hint" data-testid="icon-note">{note}</p>}
        </section>

        <section className="settings-sec">
          <b>{tx('Размер интерфейса')}</b>
          <Seg value={a.uiScale} onChange={(v) => void set({ uiScale: v })} options={UI_SCALES} />
          <p className="hint">{tx('Крупнее — удобнее на большом мониторе, мельче — больше места для таймлайна.')}</p>
        </section>

        <WorkspaceSettings />

        <DuckSection />

        <IntroSection />

        <section className="settings-sec">
          <b>{tx('Своё оформление')}</b>
          <Toggle label={tx('Подключить мои стили (custom.css и theme.json)')} on={a.custom} onChange={(v) => void set({ custom: v })} testId="custom-toggle" />
          <p className="hint">
            {tx('Свои цвета, шрифты, скругления, фон — как у сайта: правишь файлы в папке оформления, Kadro применяет изменения сразу после сохранения. Сломал вид — выключи переключатель.')}</p>
          <div className="custom-row">
            <button className="btn small" onClick={() => void openDir()} data-testid="custom-open"><FolderOpen size={13} />{tx('Открыть папку оформления')}</button>
            <button className="btn ghost small" onClick={() => api.openDocs('customize')}><BookOpen size={13} />{tx('Инструкция')}</button>
          </div>
          {(dir || custom?.dir) && <p className="custom-path" data-testid="custom-dir">{dir || custom?.dir}</p>}
          {custom?.error && <div className="warn"><TriangleAlert size={15} /><span>{custom.error}</span></div>}
          {custom?.on && custom.skipped?.length ? <p className="hint">{txj('Пропущено в theme.json: {0}', custom.skipped.join(', '))}</p> : null}
        </section>

        <PluginsSection />

        <HardwareSection />

        <AsrDeviceSection />

        <section className="settings-sec">
          <b>{tx('Качество превью')}</b>
          <Seg value={previewQuality} onChange={(v) => getState().setPreviewQuality(v)}
            options={[{ value: 'auto', label: tx('Авто') }, { value: 'high', label: tx('Высокое') }, { value: 'medium', label: tx('Среднее') }, { value: 'low', label: tx('Быстрое') }]} />
          <p className="hint">{tx('Картинка в плеере. «Авто» — при воспроизведении Kadro сам уменьшает картинку, если компьютер не успевает, и возвращает, когда успевает; на паузе — всегда чёткая. На экспорт не влияет.')}</p>
        </section>

        <PerfSection />

        <section className="settings-sec">
          <b>{tx('Лёгкие копии для монтажа')}</b>
          <Seg value={lightCopy} onChange={(v) => void getState().setLightCopy(v)} testId="light-copy"
            options={[{ value: 'auto', label: tx('Авто') }, { value: 'on', label: tx('Всегда') }, { value: 'off', label: tx('Нет') }]} />
          <p className="hint">{tx('В режиме «Авто» Kadro учитывает мощность ПК при импорте 2K и 4K. В режиме экономии копии создаются и для тяжёлых 1080p. Выбор действует на новые файлы. Экспорт использует оригиналы.')}</p>
        </section>

        <ModelsSection />

        <CacheSection />

        <UpdateSection />

        <TgSection />

        <FriendsSection />

        <StatsSection />

        <section className="settings-sec" data-testid="help">
          <b>{tx('Помощь')}</b>
          <div className="custom-row">
            <button className="btn small" onClick={() => { close(); getState().setBugOpen({ what: '' }); }} data-testid="bug-open-settings"><Bug size={13} />{tx('Сообщить об ошибке')}</button>
            <button className="btn ghost small" onClick={() => api.openDocs('guide')}><BookOpen size={13} />{tx('Инструкция')}</button>
            <button className="btn ghost small" onClick={() => void api.openUrl(TELEGRAM_CHANNEL)} data-testid="help-tg"><Send size={13} />{tx('Канал в Telegram')}</button>
            <button className="btn ghost small" onClick={() => { getState().setCoach('active'); close(); getState().setHome(false); }} data-testid="coach-again"><GraduationCap size={13} />{tx('Первый ролик за 3 шага')}</button>
            <button className="btn ghost small" onClick={startTour} data-testid="tour-again"><Compass size={13} />{tx('Экскурсия по Kadro')}</button>
          </div>
          <p className="hint">{tx('Что-то не работает или есть идея — напиши: откроется готовый отчёт на GitHub с версией Kadro и журналом.')}</p>
          <p className="hint">{tx('Новости и обновления Kadro — в канале {0}.', 't.me/kadroOffical')}</p>
        </section>
      </div>
    </div>
  );
}

/** Компьютер: процессор, память, видеокарты и чем кодируется видео (с причиной, если видеокарта не кодирует). */
export function HardwareSection() {
  const [hw, setHw] = useState<HwInfo | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void api.hardware().then(setHw); }, []);
  const recheck = async () => {
    setBusy(true);
    try {
      const current = await api.hardware(true);
      setHw(current);
      getState().setEditingHardware(current);
    } finally { setBusy(false); }
  };
  // кому обновить драйвер: производитель видеокарты, у которой кодировщик упёрся в драйвер
  const vendorOfEnc: Record<string, GpuVendor> = { nvenc: 'nvidia', amf: 'amd', qsv: 'intel' };
  const driverFix = hw?.encoders.find((e) => !e.ok && (e.code === 'driver-old' || e.code === 'no-driver') && vendorOfEnc[e.id]);
  const fixVendor = driverFix ? vendorOfEnc[driverFix.id] as 'nvidia' | 'amd' | 'intel' : null;
  return (
    <section className="settings-sec" data-testid="hw">
      <b><Cpu size={14} />{tx('Компьютер')}</b>
      {!hw ? <p className="hint">{tx('Проверяю процессор и видеокарту…')}</p> : (
        <>
          <div className="hw-list">
            <div className="hw-row"><span>{tx('Процессор')}</span><em data-testid="hw-cpu">{txj('{0}, потоков: {1}', hw.cpu || tx('неизвестный'), hw.threads)}</em></div>
            <div className="hw-row"><span>{tx('Память')}</span><em>{tx('{0} ГБ', hw.ramGb)}</em></div>
            {hw.gpus.length === 0 && <div className="hw-row"><span>{tx('Видеокарта')}</span><em>{tx('не определилась')}</em></div>}
            {hw.gpus.map((g, i) => (
              <div className="hw-row" key={i} data-testid="hw-gpu"><span>{tx('Видеокарта')}</span>
                <em>{g.name}{g.driver ? tx(', драйвер {0}', g.driver) : ''}{g.vramGb ? tx(', {0} ГБ', g.vramGb) : ''}</em></div>
            ))}
          </div>
          <div className="hw-enc-list">
            {hw.encoders.map((e) => (
              <div key={e.id} className={`hw-enc ${e.ok ? 'ok' : 'bad'}`} data-testid={`hw-enc-${e.id}`} title={e.detail}>
                {e.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                <span><b>{encoderName(e.id)}</b> — {reasonText(e, hw.gpus)}</span>
              </div>
            ))}
          </div>
          <p className="hint" data-testid="hw-summary">{hw.best
            ? tx('Экспорт в режиме «Авто» кодирует видео: {0}. Это в несколько раз быстрее процессора.', encoderLabel(hw.best))
            : tx('Видео кодирует процессор — медленнее, чем видеокарта, но качество то же.')}</p>
          <div className="custom-row">
            <button className="btn small" disabled={busy} onClick={() => void recheck()} data-testid="hw-recheck"><RefreshCw size={13} />{busy ? tx('Проверяю…') : tx('Проверить снова')}</button>
            {fixVendor && <button className="btn small primary" onClick={() => void api.openDriverPage(fixVendor)} data-testid="hw-driver">{tx('Скачать драйвер {0}', { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel' }[fixVendor])}</button>}
          </div>
          {fixVendor && <p className="hint">{tx('После обновления драйвера нажми «Проверить снова» — перезапускать Kadro не нужно.')}</p>}
        </>
      )}
    </section>
  );
}

/** «В 3,2 раза», «в 2 раза», «в 5 раз» (по-английски — «3.2 times»). */
function timesText(x: number): string {
  const n = x.toLocaleString(uiLocale(), { maximumFractionDigits: 1 });
  const word = Number.isInteger(x) ? pluralForm(x, tx('раз'), tx('раза'), tx('раз')) : tx('раза');
  return `${n} ${word}`;
}
const ASR_SHORT: Record<string, string> = { ru: 'GigaAM', multi: 'Parakeet' };

/** Распознавание речи (автосубтитры): на видеокарте через DirectML или на процессоре; «Авто» сравнивает и выбирает быстрое. */
function AsrDeviceSection() {
  const [info, setInfo] = useState<AsrDeviceInfo | null>(null);
  useEffect(() => { void api.asrDeviceInfo().then(setInfo); }, []);
  if (!info) return null;
  const set = (d: AsrDevicePref) => void api.setAsrDevice(d).then(setInfo);
  const benches = Object.entries(info.bench);
  const status = (): string => {
    if (!info.available) {
      if (info.why === 'gpu') return tx('Видеокарта не определилась — распознаю на процессоре.');
      if (info.why === 'build') return tx('В этой установке нет распознавания на видеокарте — распознаю на процессоре. Поможет переустановка Kadro.');
      return tx('Распознавание на видеокарте работает в Windows 10 и 11 — здесь распознаю на процессоре.');
    }
    if (info.pref === 'cpu') return tx('Распознаю на процессоре.');
    if (info.failed) return info.pref === 'gpu'
      ? tx('В прошлый раз видеокарта не включилась. Попробую снова, а не выйдет — распознаю на процессоре.')
      : tx('Видеокарта не подошла для распознавания — распознаю на процессоре.');
    if (info.pref === 'gpu') return tx('Распознаю на видеокарте.');
    if (!benches.length) return tx('При первом распознавании Kadro сравнит видеокарту и процессор на твоей записи и дальше будет распознавать на том, что быстрее.');
    return '';
  };
  const st = status();
  return (
    <section className="settings-sec" data-testid="asr-device-sec">
      <b><AudioLines size={14} />{tx('Распознавание речи')}</b>
      <Seg testId="asr-device" value={info.pref} onChange={set}
        options={[{ value: 'auto', label: tx('Авто') }, { value: 'gpu', label: tx('Видеокарта') }, { value: 'cpu', label: tx('Процессор') }]} />
      {st && <p className="hint" data-testid="asr-device-status" title={info.failed}>{st}</p>}
      {info.available && info.pref === 'auto' && !info.failed && benches.map(([m, b]) => (
        <p className="hint" key={m} data-testid={`asr-bench-${m}`}>
          {gpuWins(b)
            ? tx('{0}: на видеокарте в {1} быстрее — распознаю на ней.', ASR_SHORT[m] ?? m, timesText(gpuSpeedup(b)))
            : tx('{0}: на видеокарте не заметно быстрее — распознаю на процессоре.', ASR_SHORT[m] ?? m)}
        </p>
      ))}
      {info.last && (
        <p className="hint small" data-testid="asr-last">
          {tx('Последний раз: {0} с речи за {1} с — на {2}.', Math.round(info.last.speechSec), info.last.decodeSec.toLocaleString(uiLocale(), { maximumFractionDigits: 1 }), info.last.device === 'gpu' ? tx('видеокарте') : tx('процессоре'))}
        </p>
      )}
      {info.available && (benches.length > 0 || info.failed) && (
        <div className="custom-row">
          <button className="btn small" onClick={() => void api.resetAsrBench().then(setInfo)} data-testid="asr-rebench"><RefreshCw size={13} />{tx('Сравнить заново')}</button>
        </div>
      )}
    </section>
  );
}

/** Модели ИИ: что скачано, скачать, скачать в браузере и указать файл, удалить. */
function ModelsSection() {
  const [asr, setAsr] = useState<ModelInfo[]>([]);
  const [voices, setVoices] = useState<VoiceInfo[]>([]);
  const [mt, setMt] = useState<string[]>([]);
  const jobs = useStore((s) => s.jobs);
  const job = Object.values(jobs).find((j) => /^(dl|tdl|imp)_/.test(j.id));
  const reload = async () => {
    const [a, v, m] = await Promise.all([api.models(), api.ttsVoices(), api.mtInfo().catch(() => ({ ready: [] as string[] }))]);
    setAsr(a); setVoices(v); setMt(m.ready);
  };
  useEffect(() => { void reload(); }, []);
  const after = (p: Promise<unknown>) => void p.finally(() => void reload());
  const row = (what: 'asr' | 'tts', id: string, label: string, sizeMb: number, ready: boolean) => (
    <div className={`model-row ${ready ? 'ready' : ''}`} key={`${what}-${id}`} data-testid={`model-${what}-${id}`}>
      <div className="model-name"><span>{label}</span><em>{ready ? tx('скачана') : tx('{0} МБ', sizeMb)}</em></div>
      <div className="model-btns">
        {ready
          ? <button className="btn ghost small" disabled={!!job} onClick={() => after(api.deleteModel(what, id))} data-testid="model-del" title={tx('Удалить с диска — освободит место, скачать можно снова')}><Trash2 size={13} /></button>
          : <>
            <button className="btn small" disabled={!!job} onClick={() => after(what === 'asr' ? ensureModel(id as ModelInfo['id']) : ensureVoice(id as VoiceInfo['id']))} data-testid="model-dl"><Download size={13} />{tx('Скачать')}</button>
            <button className="btn ghost small" disabled={!!job} onClick={() => void modelInBrowser(what, id)} title={tx('Скачать файл в браузере — если Kadro сам не может (VPN, прокси, антивирус)')} data-testid="model-browser"><Globe size={13} /></button>
            <button className="btn ghost small" disabled={!!job} onClick={() => after(importModelFile(what, id))} title={tx('Из файла…')} data-testid="model-file"><FileUp size={13} /></button>
          </>}
      </div>
    </div>
  );
  return (
    <section className="settings-sec" data-testid="models">
      <b><Brain size={14} />{tx('Модели ИИ')}</b>
      <p className="hint">{tx('Скачиваются один раз и дальше работают без интернета. Не скачивается — нажми значок глобуса: файл скачает браузер, потом укажи его кнопкой со стрелкой («Из файла…»).')}</p>
      {job && <div className="model-job" data-testid="model-job"><span>{job.stage ?? job.label}</span><Progress value={job.progress} /></div>}
      <div className="model-group">{tx('Субтитры (распознавание речи)')}</div>
      {asr.map((m) => row('asr', m.id, m.label, m.sizeMb, m.ready))}
      <div className="model-group">{tx('Озвучка текста')}</div>
      {voices.filter((v, i) => voices.findIndex((x) => x.pack === v.pack) === i).map((v) => {
        // студийные английские голоса лежат одним архивом
        const same = voices.filter((x) => x.pack === v.pack);
        return row('tts', v.id, same.length > 1 ? tx('Студийные английские голоса ({0}): {1}', same.length, same.map((x) => x.label.split(' ')[0]).join(', ')) : v.label, v.sizeMb, v.ready);
      })}
      <p className="hint" data-testid="models-mt">{mt.length
        ? txj('Перевод субтитров: есть {0}. Другие языки скачаются сами при первом переводе.', mt.join(', '))
        : tx('Перевод субтитров: модели скачаются сами при первом переводе.')}</p>
    </section>
  );
}

/** Плагины-шейдеры: папка, что подключено, ошибки в файлах. */
function PluginsSection() {
  useGlCatalog();
  const [dir, setDir] = useState('');
  const list = glPlugins();
  const errors = glPluginErrors();
  return (
    <section className="settings-sec" data-testid="plugins">
      <b><Puzzle size={14} />{tx('Плагины')}</b>
      <p className="hint">
        {tx('Дополнительные переходы и эффекты: из каталога сообщества в один щелчок или свой файл .glsl (можно просто перетащить его в окно Kadro). Подходит любой переход с gl-transitions.com.')}</p>
      <div className="custom-row">
        <button className="btn small primary" onClick={() => { getState().setSettingsOpen(false); getState().setPluginCatalogOpen(true); }} data-testid="plugins-catalog"><LayoutGrid size={13} />{tx('Мастерская')}</button>
        <button className="btn small" onClick={() => void api.pickPluginFiles().then(reportInstall)} data-testid="plugins-from-file"><FileUp size={13} />{tx('Из файла…')}</button>
        <button className="btn ghost small" onClick={() => void api.openPluginsDir().then(setDir)} data-testid="plugins-open"><FolderOpen size={13} />{tx('Папка')}</button>
        <button className="btn ghost small" onClick={() => api.openDocs('plugins')}><BookOpen size={13} />{tx('Как написать плагин')}</button>
      </div>
      {dir && <p className="custom-path" data-testid="plugins-dir">{dir}</p>}
      {list.length > 0 && (
        <ul className="plugin-list" data-testid="plugins-list">
          {list.map((d) => (
            <li key={d.id} data-testid={`plugin-${d.id}`}>
              <em>{d.kind === 'transition' ? tx('переход') : tx('эффект')}</em>{d.name}{d.author ? <span> · {d.author}</span> : null}
              {d.source && <button className="icon-btn plugin-del" title={tx('Удалить плагин')} data-testid="plugin-remove"
                onClick={() => void api.removePlugin(d.source!).then((ok) => getState().toast(ok ? tx('«{0}» удалён', d.name) : tx('Не удалось удалить'), ok ? 'info' : 'err'))}><Trash2 size={13} /></button>}
            </li>
          ))}
        </ul>
      )}
      {errors.map((e) => <div key={e.file + e.message} className="warn" data-testid="plugin-error" title={e.file}><TriangleAlert size={15} /><span>{e.message}</span></div>)}
    </section>
  );
}

/** Место на диске: превью и миниатюры (пересоздаются сами) и служебные копии (реверс, ИИ, группы). */
function CacheSection() {
  const [info, setInfo] = useState<CacheInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => { void api.cacheInfo().then(setInfo); }, []);
  const clear = async (what: 'preview' | 'derived') => {
    setBusy(true);
    try {
      // не трогаем то, что нужно открытому проекту — и его истории правок (Ctrl+Z)
      const s = getState();
      const refs = [...collectPaths([s.project, s.past, s.future])];
      const r = await api.clearCache(what, refs);
      setInfo(r.info);
      setNote(r.removed ? tx('Освобождено {0}.', fmtBytes(r.freed)) : tx('Удалять нечего — всё нужно проектам.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="settings-sec" data-testid="cache">
      <b><HardDrive size={14} />{tx('Место на диске')}</b>
      <div className="cache-row">
        <div><span>{tx('Превью и миниатюры')}</span><em data-testid="cache-preview">{info ? fmtBytes(info.preview) : '…'}</em></div>
        <button className="btn small" disabled={busy || !info?.preview} onClick={() => void clear('preview')} data-testid="cache-clear-preview">{tx('Очистить')}</button>
      </div>
      <p className="hint">{tx('Лёгкие копии видео для плеера, кадры на таймлайне, волны звука. Пересоздаются сами, когда понадобятся; файлы открытого проекта не удаляются.')}</p>
      <div className="cache-row">
        <div><span>{tx('Служебные копии')}</span><em data-testid="cache-derived">{info ? fmtBytes(info.derived) : '…'}</em></div>
        <button className="btn small" disabled={busy || !info?.derived} onClick={() => void clear('derived')} data-testid="cache-clear-derived">{tx('Удалить ненужные')}</button>
      </div>
      <p className="hint">{tx('Реверс и замедление, результаты ИИ, группы, 3D, озвучка. Удаляются только копии, которых нет ни в открытом, ни в недавних проектах, ни в черновиках.')}</p>
      {!!info?.kept && <p className="hint">{txj('Записи голоса и журналы — {0}, не удаляются.', fmtBytes(info.kept))}</p>}
      {note && <p className="hint" data-testid="cache-note">{note}</p>}
    </section>
  );
}

function iconNote(windows?: boolean, shortcuts?: number): string {
  if (!windows) return tx('Значок окна поменялся.');
  if (!shortcuts) return tx('Значок окна поменялся. Ярлыков Kadro не нашлось или у них уже этот значок.');
  return tx('Готово: поменял значок у ярлыков ({0}). Если на рабочем столе ещё старый — нажми на нём F5.', shortcuts);
}

/** Заставка при запуске: значок раскрывается в окно, пока Kadro загружается. */
function IntroSection() {
  const [on, setOn] = useState(api.intro?.on !== false);
  return (
    <section className="settings-sec" data-testid="intro-sec">
      <b>{tx('Заставка при запуске')}</b>
      <Toggle label={tx('Показывать заставку')} on={on} onChange={(v) => { setOn(v); api.setIntro(v); }} testId="intro-toggle" />
      <p className="hint">{tx('Значок Kadro раскрывается в окно — пока программа загружается, так что запуск не медленнее. Щелчок или любая клавиша — пропустить. Если в Windows выключены анимации, заставки нет.')}</p>
    </section>
  );
}

/** Музыка тише под голос — во всех проектах: где говорят, музыка сама приглушается. */
function DuckSection() {
  const [d, setD] = useState(duckNow());
  const put = (patch: Partial<DuckSettings>) => {
    const next = { ...d, ...patch };
    setD(next);
    setDuck(next);
    void api.setDuck(patch);
  };
  return (
    <section className="settings-sec" data-testid="duck-sec">
      <b>{tx('Музыка тише под голос')}</b>
      <Toggle label={tx('Приглушать музыку, когда говорят')} on={d.on} onChange={(on) => put({ on })} testId="duck-toggle" />
      {d.on && <Seg value={d.level} onChange={(level) => put({ level })} options={DUCK_LEVELS} testId="duck-level" />}
      <p className="hint">{tx('Во всех проектах: где в видео, записи с микрофона, озвучке или дубляже говорят, музыка на дорожках звука сама становится тише и плавно возвращается. И в плеере, и в готовом видео.')}</p>
    </section>
  );
}

/** «Друзья и награды»: «Набор создателя», мой код приглашения, ввод кода друга или ответного кода. */
/** Монтаж с телефона: свой Telegram-бот (токен от @BotFather, привязка кодом). */
function TgSection() {
  const [st, setSt] = useState<TgState | null>(null);
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void api.tgGet().then(setSt);
    return api.onTgState(setSt);
  }, []);
  if (!st) return null;
  const saveToken = async () => {
    setSaving(true);
    try { setSt(await api.tgSet({ token })); setToken(''); } finally { setSaving(false); }
  };
  const statusText = st.status === 'error' && st.error ? st.error
    : !st.on ? tx('Выключено.')
    : st.status === 'ready' ? (st.paired ? tx('Работает: бот @{0} принимает видео от {1}.', st.bot ?? '', st.ownerName ?? tx('тебя')) : tx('Бот @{0} подключён. Осталось привязать твой Telegram — шаг 3.', st.bot ?? ''))
    : tx('Подключаюсь к Telegram…');
  return (
    <section className="settings-sec tg-sec" data-testid="tg-sec">
      <b>{tx('Монтаж с телефона (Telegram)')}</b>
      <p className="hint">{tx('Пришли видео своему боту в Telegram — Kadro на этом компьютере соберёт авто-ролик или сделает субтитры и пришлёт готовый ролик в чат. Работает, пока Kadro открыт (можно свернуть к часам). Видео остаются у тебя: Kadro качает их прямо из Telegram.')}</p>
      <ol className="tg-steps">
        <li>{tx('В Telegram открой @BotFather → /newbot → придумай имя. Он пришлёт токен — длинную строку вида 123456789:AAH…')}</li>
        <li>
          {tx('Вставь токен сюда:')}
          <div className="custom-row">
            <input className="input" type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)}
              placeholder={st.hasToken ? tx('Токен сохранён — вставь новый, чтобы заменить') : '123456789:AAH…'} data-testid="tg-token" />
            <button className="btn" disabled={!token.trim() || saving} onClick={() => void saveToken()} data-testid="tg-save">{tx('Сохранить')}</button>
          </div>
        </li>
        <li>
          {st.code && st.bot
            ? <>{tx('Напиши боту @{0} этот код:', st.bot)} <b className="tg-code" data-testid="tg-code">{st.code}</b> <button className="btn small" onClick={() => void api.tgOpenBot()} data-testid="tg-open"><Send size={13} />{tx('Открыть бота')}</button></>
            : st.paired ? tx('Твой Telegram привязан — бот слушается только тебя.') : tx('Когда бот подключится, здесь появится код — его нужно отправить боту.')}
        </li>
      </ol>
      {st.hasToken && <Toggle label={tx('Принимать видео из Telegram')} on={st.on} onChange={(on) => void api.tgSet({ on }).then(setSt)} testId="tg-on" />}
      <p className={`hint small ${st.status === 'error' ? 'warn-text' : ''}`} data-testid="tg-status">{statusText}</p>
      {st.hasToken && (
        <div className="custom-row">
          {st.paired && <button className="btn small ghost" onClick={() => void api.tgUnpair().then(setSt)} data-testid="tg-unpair">{tx('Отвязать Telegram')}</button>}
          <button className="btn small ghost" onClick={() => void api.tgSet({ token: null, on: false }).then(setSt)} data-testid="tg-forget">{tx('Удалить токен')}</button>
        </div>
      )}
      <p className="hint small">{tx('Токен хранится зашифрованным на этом компьютере. Kadro отвечает только тому, кто прислал код, — чужие видео бот не принимает. Telegram даёт ботам скачивать видео до 20 МБ и отправлять до 50 МБ: присылай видео обычным сообщением, не файлом.')}</p>
    </section>
  );
}

function FriendsSection() {
  const rw = useStore((st) => st.rewards);
  const [input, setInput] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  if (!rw) return null;
  const open = rewardsOpen(rw);
  const copy = async (text: string, done: string) => {
    try { await navigator.clipboard.writeText(text); getState().toast(done, 'ok'); } catch { getState().toast(tx('Не удалось скопировать'), 'err'); }
  };
  const invite = tx('Монтирую в Kadro — как CapCut Pro, только бесплатно и работает в России. Скачай: {0} и введи мой код {1} в «Настройки» → «Друзья» — получишь «Набор создателя».', `https://kadro-editor.github.io/?ref=${rw.code}`, showCode(rw.code));
  const enter = async () => {
    const r = await api.rewardsCode(input);
    if (!r.ok) {
      const why: Record<typeof r.error, string> = {
        format: tx('Код не подходит — проверь буквы. Код друга — 6 знаков, ответный — 10.'),
        own: tx('Это твой собственный код — его вводит друг.'),
        used: tx('Код друга можно ввести только один раз.'),
        notmine: tx('Это ответный код не для тебя — его нужно ввести тому, чей код вводил друг.'),
        again: tx('Этот друг уже засчитан.'),
      };
      setMsg({ ok: false, text: why[r.error] });
      return;
    }
    getState().setRewards(r.rewards);
    setInput('');
    if (r.reply) {
      setReply(r.reply);
      setMsg({ ok: true, text: tx('Готово — «Набор создателя» открыт! Отправь другу ответный код ниже: у него набор тоже откроется.') });
    } else setMsg({ ok: true, text: tx('Друг засчитан — спасибо! Приглашено: {0}.', r.rewards.invited.length) });
  };
  return (
    <section className="settings-sec" id="friends-sec" data-testid="friends-sec">
      <b>{tx('Друзья и «Набор создателя»')}</b>
      <div className={`friends-status ${open ? 'on' : ''}`} data-testid="friends-status">
        {open ? <><Star size={15} fill="currentColor" />{tx('Набор открыт: стикеры с маскотом Kadro, фоны «Золото», «Цвета Kadro», «Розовое сияние» и надписи «Золото», «В стиле Kadro».')}</>
          : <><Lock size={15} />{tx('Набор закрыт. В нём стикеры с маскотом Kadro, эксклюзивные фоны и надписи. Открывается любым способом:')}</>}
      </div>
      {!open && (
        <ol className="friends-ways">
          <li>{tx('Сохрани ролик с концовкой «Сделано в Kadro» (переключатель в окне экспорта).')}</li>
          <li>{tx('Или пригласи друга: он вводит твой код — набор у него, присылает тебе ответный код — набор у тебя.')}</li>
        </ol>
      )}
      <div className="friends-code">
        <span className="hint">{tx('Твой код:')}</span><code data-testid="friends-code">{showCode(rw.code)}</code>
        <button className="btn small" onClick={() => void copy(invite, tx('Приглашение скопировано — отправь его другу'))} data-testid="friends-copy"><Copy size={13} />{tx('Скопировать приглашение')}</button>
      </div>
      <div className="custom-row">
        <input className="input" style={{ flex: 1, minWidth: 0 }} value={input} onChange={(e) => setInput(e.target.value)} placeholder={tx('Код друга или ответный код')} data-testid="friends-input"
          onKeyDown={(e) => { if (e.key === 'Enter' && input.trim()) void enter(); }} />
        <button className="btn small primary" disabled={!input.trim()} onClick={() => void enter()} data-testid="friends-enter">{tx('Ввести')}</button>
      </div>
      {msg && <p className={`hint ${msg.ok ? '' : 'bad'}`} data-testid="friends-msg">{msg.text}</p>}
      {reply && (
        <div className="friends-code">
          <span className="hint">{tx('Ответный код для друга:')}</span><code data-testid="friends-reply">{reply}</code>
          <button className="btn small" onClick={() => void copy(reply, tx('Ответный код скопирован'))}><Copy size={13} />{tx('Скопировать')}</button>
        </div>
      )}
      {rw.invited.length > 0 && <p className="hint" data-testid="friends-count">{tx('Приглашено друзей: {0}', rw.invited.length)}</p>}
    </section>
  );
}

/** Анонимная статистика: согласие (то же, что галочка при знакомстве). */
function StatsSection() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { void api.statsGet().then(setOn); }, []);
  if (on === null) return null;
  return (
    <section className="settings-sec" data-testid="stats-sec">
      <b>{tx('Анонимная статистика')}</b>
      <Toggle label={tx('Помогать Kadro анонимной статистикой')} on={on} onChange={(v) => { setOn(v); void api.statsSet(v); }} testId="stats-toggle" />
      <p className="hint">{tx('Раз в день Kadro сообщает счётчику: «запустили», версию и какими функциями пользовались (экспорт, авто-ролик, фоны…). Без имени, почты, файлов, названий проектов и cookies. Так видно, что людям нужно, — и что делать дальше.')}</p>
    </section>
  );
}

function PerfSection() {
  const mode = useStore((st) => st.perfMode);
  const budget = useStore((st) => st.budget);
  const quality = useStore((st) => st.previewQuality);
  const names = { eco: tx('Экономия'), balanced: tx('Баланс'), full: tx('Максимум') };
  const reasons = {
    cpu: tx('У процессора до четырёх потоков.'),
    memory: tx('Доступно до 8 ГБ оперативной памяти.'),
    graphics: tx('До восьми потоков без обнаруженной графики NVIDIA или AMD.'),
    balanced: tx('Для «Максимума» Kadro рекомендует от 12 потоков и 16 ГБ оперативной памяти.'),
    vram: tx('Kadro не обнаружил видеокарту NVIDIA или AMD с 8 ГБ памяти или больше.'),
    powerful: tx('У процессора от 12 потоков, у видеокарты от 8 ГБ памяти, у ПК от 16 ГБ оперативной памяти.'),
    unknown: tx('Данные о компьютере пока недоступны.'),
  };
  return (
    <section className="settings-sec" data-testid="perf-sec">
      <b><Cpu size={14} />{tx('Производительность')}</b>
      <Seg value={mode} onChange={(v) => getState().setPerfMode(v)} testId="perf-mode"
        options={[{ value: 'auto', label: tx('Авто') }, { value: 'on', label: names.eco }, { value: 'balanced', label: names.balanced }, { value: 'off', label: names.full }]} />
      <p className="hint" data-testid="perf-state" aria-live="polite">
        {tx('Сейчас включён профиль «{0}».', names[budget.profile])}{' '}
        {budget.profile !== budget.recommended && tx('Выбор Kadro — «{0}».', names[budget.recommended])}{' '}
        {reasons[budget.reason]}
      </p>
      <div className="hw-list" data-testid="perf-limits">
        <div className="hw-row"><span>{tx('Превью')}</span><em>
          {tx('до {0}p · до {1} к/с', previewLimits(quality, budget).cap, budget.fps)}
          {quality !== 'auto' && tx(' · размер задан вручную')}
        </em></div>
        <div className="hw-row"><span>{tx('Автомонтаж')}</span><em>{tx('Видео для одновременного анализа — до {0}', budget.scans)}</em></div>
        <div className="hw-row"><span>{tx('Импорт')}</span><em>{tx('Фоновых задач — до {0}, потоков кодировщика на каждую — до {1}', budget.background, budget.perJob)}</em></div>
      </div>
      <p className="hint small">{tx('При воспроизведении и записи Kadro запускает новые фоновые задачи по одной. Профиль не меняет качество экспорта.')}</p>
    </section>
  );
}
