import { AudioLines, Check, Headphones, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { masterInputs, masterPreview, masterRows, type MasterOutput, type MixRole } from '../../shared/audioMix';
import { DUCK_LEVELS } from '../../shared/duck';
import { tx } from '../../shared/i18n';
import { projectDuration } from '../../shared/timeline';
import { cancelJob, runJob } from '../actions';
import { getState, useStore } from '../store';
import { fmtTime, uidShort } from '../util';
import { Progress } from './controls';
import { RecutPlayer } from './RecutPlayer';
import './SoundReview.css';

const gain = (v:number) => (v > 0 ? '+' : '') + v.toFixed(1);

export default function AudioMaster({close}:{close:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<string | null>(null);
  const [base] = useState(() => getState().project);
  const rows = useMemo(() => masterRows(base), [base]);
  const [choices,setChoices] = useState(new Map<string,MixRole>());
  const [level,setLevel] = useState<number | undefined>(base.settings.masterDuck ?? 0.35);
  const [processed,setProcessed] = useState<MasterOutput[]>();
  const [after,setAfter] = useState(false);
  const [error,setError] = useState('');
  const [cue,setCue] = useState<{t:number; play?:boolean}>(()=>({ t:rows.find(r=>r.role==='voice')?.clip.start ?? getState().playhead }));
  const [jobId,setJobId] = useState('');
  const job = useStore(s => s.jobs[jobId]);
  const assets = useStore(s => s.project.assets);
  const stale = useStore(s => s.project.tracks !== base.tracks || s.project.settings !== base.settings) ||
    rows.some(r => !assets.some(a => a.id === r.asset.id && a.path === r.asset.path && !a.missing));
  const inputs = useMemo(()=>masterInputs(rows,choices),[rows,choices]);
  const original = useMemo(()=>({...base,assets}),[base,assets]);
  const draft = useMemo(()=>processed ? masterPreview(original,choices,processed,level) : original,[original,choices,processed,level]);
  const ready = draft !== original;
  const stats = useMemo(()=>new Map(processed?.map(p=>[p.id,p])),[processed]);
  const disabled = !!jobId || stale;
  useLayoutEffect(()=>{
    const d = dialog.current!;
    d.showModal();
    return () => { if (pending.current) cancelJob(pending.current); pending.current=null; d.close(); };
  },[]);

  const prepare = async () => {
    if (pending.current || !inputs.length || stale) return;
    const id = 'am_'+uidShort();
    pending.current = id;
    setJobId(id);
    setError('');
    try {
      const result = await runJob(tx('Сведение звука'), {kind:'audioMaster',jobId:id,clips:inputs});
      if (pending.current !== id) return;
      if (!result.ok || result.output?.kind !== 'audioMaster') throw new Error(result.error || tx('Не удалось подготовить звук.'));
      setProcessed(result.output.clips);
      setAfter(true);
      setCue({t:rows.find(r=>r.clip.id===inputs[0].id)!.clip.start});
    } catch (e) {
      if (pending.current === id) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (pending.current === id) { pending.current=null; setJobId(''); }
    }
  };
  const apply = () => {
    const s = getState();
    if (stale || !ready || s.project.tracks !== base.tracks || s.project.settings !== base.settings) return;
    s.commit(p => ({...p,tracks:draft.tracks,settings:draft.settings,updatedAt:Date.now()}));
    close();
    s.toast(tx('Звук сведён. Ctrl+Z вернёт исходный вариант.'),'ok');
  };
  return <dialog className="sound-review" data-testid="audio-master" ref={dialog} aria-label="Audio Master"
    onCancel={e=>{e.preventDefault();close();}} onKeyDown={e=>e.stopPropagation()} onDrop={e=>{e.preventDefault();e.stopPropagation();}}>
    <header>
      <AudioLines size={24}/>
      <div><h3>Audio Master</h3><span>{tx('Шумоподавление, мягкие шипящие и единая громкость речи')}</span></div>
      <button className="icon-btn" onClick={close} aria-label={tx('Закрыть')}><X size={18}/></button>
    </header>
    {!rows.length ? <div className="sound-empty">{tx('Добавь видео со звуком или запись голоса. Отключённые и заблокированные дорожки, группы и короткие звуковые эффекты пропускаются.')}</div> :
      <div className="sound-layout">
        <aside className="sound-list">
          <strong>{tx('Роли клипов')}</strong>
          <p>{tx('Если микрофон записан отдельно, выбери для него «Голос».')}</p>
          {rows.map(({clip,asset,role,musicAllowed}) => {
            const info = stats.get(clip.id);
            return <div key={clip.id} className="sound-row">
              <button onClick={()=>setCue({t:clip.start,play:true})} title={asset.name}>
                <Headphones size={14}/><span>{asset.name}</span><time>{fmtTime(clip.start)}</time>
              </button>
              <select className="input" value={choices.get(clip.id) ?? role} aria-label={asset.name} disabled={disabled}
                data-testid="master-role" onChange={e=>{
                  setChoices(new Map(choices).set(clip.id,e.target.value as MixRole));
                  setProcessed(undefined); setAfter(false); setError('');
                }}>
                <option value="voice">{tx('Голос')}</option>
                {musicAllowed && <option value="music">{tx('Музыка')}</option>}
                <option value="dry">{tx('Без обработки')}</option>
              </select>
              {info && <p>{info.measured ? tx('Низ {0} дБ · верх {1} дБ',gain(info.correction.bass),gain(info.correction.air)) : tx('Мало сигнала для подстройки тембра.')}</p>}
            </div>;
          })}
        </aside>
        <section>
          <div className="sound-label">
            <label>{tx('Музыка во время речи')}
              <select className="input" data-testid="master-level" value={level ?? ''} disabled={stale}
                onChange={e=>setLevel(e.target.value ? Number(e.target.value) : undefined)}>
                <option value="">{tx('Как в настройках')}</option>
                <option value="1">{tx('Не приглушать')}</option>
                {DUCK_LEVELS.map(l=><option key={l.value} value={l.value}>{l.label}</option>)}
              </select>
            </label>
            <p>{tx('Для роли «Голос» Kadro заменит голосовые эффекты студийной обработкой, подстроит тембр между дублями и установит громкость клипа на 100%.')}</p>
          </div>
          <RecutPlayer project={after && ready ? draft : original} from={0} to={projectDuration(original)} cue={cue} />
          <div className="sound-controls">
            <button className="btn small" data-testid="master-before" aria-pressed={!after} onClick={()=>setAfter(false)}>{tx('До')}</button>
            <button className="btn small" data-testid="master-after" disabled={!ready} aria-pressed={after} onClick={()=>setAfter(true)}>{tx('После')}</button>
            <span>{ready ? tx('Переключай звук во время просмотра.') : tx('Голосовых клипов · {0}',inputs.length)}</span>
          </div>
        </section>
      </div>}
    <footer>
      <div role="status">{stale ? tx('Монтаж изменился. Открой проверку заново.') : error || (jobId ?
        <>{job?.stage || tx('Сведение звука')}<Progress value={job?.progress ?? 0}/></> :
        !inputs.length ? tx('Нужен хотя бы один клип с ролью «Голос».') : tx('Изменения затронут только этот проект.'))}</div>
      <button className="btn small" onClick={close}>{tx('Отмена')}</button>
      {ready ? <button className="btn primary" data-testid="master-apply" disabled={disabled} onClick={apply}><Check size={16}/>{tx('Применить')}</button> :
        <button className="btn primary" data-testid="master-prepare" disabled={disabled || !inputs.length} onClick={()=>void prepare()}>{tx('Сделать студийный звук')}</button>}
    </footer>
  </dialog>;
}
