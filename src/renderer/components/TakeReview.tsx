import { Check, Clapperboard, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { tx } from '../../shared/i18n';
import { assembleTakes, spokenTakes, takeDefaults, takeRanges, type SpokenTake } from '../../shared/spokenTakes';
import { cutLength, mapTime, transcriptWords } from '../../shared/textEdit';
import { projectDuration } from '../../shared/timeline';
import { getState, useStore } from '../store';
import { fmtTime } from '../util';
import { RecutPlayer } from './RecutPlayer';
import './SoundReview.css';

const letter = (n:number) => n<26 ? String.fromCharCode(65+n) : String(n+1);
const notes = (t:SpokenTake)=>[
  t.fillers ? tx('Заминки · {0}',t.fillers) : tx('Без слов-паразитов'),
  t.pauses>.1 && tx('Паузы · {0} с',t.pauses.toFixed(1)),
  t.level==='quiet' && tx('Тихий звук'), t.level==='hot' && tx('Возможен перегруз'),
  t.level==='ok' && tx('Уровень в норме'), t.level==='unknown' && tx('Без оценки звука'),
].filter(Boolean).join(' · ');

export default function TakeReview({close}:{close:()=>void}) {
  const d = useRef<HTMLDialogElement>(null);
  const [base] = useState(()=>getState().project);
  const words = useMemo(()=>transcriptWords(base),[base]);
  const groups = useMemo(()=>spokenTakes(base,words),[base,words]);
  const [picks,setPicks] = useState(()=>takeDefaults(groups));
  const [index,setIndex] = useState(0);
  const [audition,setAudition] = useState(groups[0]?.best ?? 0);
  const [cue,setCue] = useState<{t:number;play:boolean}>();
  const [trial,setTrial] = useState(false);
  const [draft,setDraft] = useState(base);
  const group=groups[index], take=group?.takes[audition];
  const ranges = useMemo(()=>takeRanges(base,words,groups,picks),[base,words,groups,picks]);
  const stale = useStore(s=>s.project.tracks!==base.tracks || s.project.settings!==base.settings);
  const select = (i:number,k:number)=>{
    setIndex(i); setAudition(k); setTrial(false);
    setCue({t:Math.max(0,groups[i].takes[k].start-.07),play:true});
  };
  const keep=(k:number)=>{
    setPicks(old=>old.map((n,i)=>i===index?k:n));
    setTrial(false);
  };
  useLayoutEffect(()=>{
    const dialog=d.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  const preview=()=>{
    if (!ranges.length || stale) return;
    if (trial) { setTrial(false); return; }
    setDraft(assembleTakes(base,ranges)); setTrial(true);
    setCue({t:Math.max(0,mapTime(group.takes[0].start,ranges)-.4),play:true});
  };
  const apply=()=>{
    const s=getState();
    if (!trial || draft===base || s.project.tracks!==base.tracks || s.project.settings!==base.settings) return;
    s.commit(p=>({...draft,assets:p.assets}));
    s.setPlayhead(mapTime(group.takes[0].start,ranges));
    close();
    s.toast(tx('Дубли собраны. Ctrl+Z вернёт исходный вариант.'),'ok');
  };
  return <dialog ref={d} className="sound-review" data-testid="take-review" aria-label={tx('Лучший дубль')}
    onCancel={e=>{e.preventDefault();close();}} onKeyDown={e=>e.stopPropagation()} onDrop={e=>{e.preventDefault();e.stopPropagation();}}>
    <header>
      <Clapperboard size={23}/><div><h3>{tx('Лучший дубль')}</h3>
        <span>{tx('Сравни соседние повторы и выбери, какую запись оставить.')}</span></div>
      <button className="icon-btn" onClick={close} aria-label={tx('Закрыть')}><X size={18}/></button>
    </header>
    {!group ? <div className="sound-empty">{tx('Соседних повторов не нашлось. Нужны похожие фразы от трёх разных слов с паузой до шести секунд.')}</div> :
      <div className="sound-layout">
        <aside className="sound-list">
          <strong>{tx('Повторяющиеся фразы · {0}',groups.length)}</strong>
          {groups.map((g,i)=><button className="take-phrase" key={g.takes[0].first} aria-pressed={i===index}
            data-testid="take-group" onClick={()=>select(i,picks[i]===-1?g.best:picks[i])}>
            <span>{g.takes[0].text}</span>
            <small>{fmtTime(g.takes[0].start)} · {picks[i]===-1 ? tx('Оставить всё') : tx('Оставить {0}',letter(picks[i]))}</small>
          </button>)}
        </aside>
        <section>
          <div className="sound-label">
            <strong>{trial?tx('Смонтированный ролик'):take.text}</strong>
            <p>{!group.editable ? tx('Только просмотр. Проверь замки, звук основной дорожки, закрепления, переходы и наложения.') :
              !group.exact ? tx('Реплики отличаются. Прослушай их перед выбором.') : tx('Совпадающие реплики отобраны по паузам, заминкам и пикам звука.')}</p>
          </div>
          <RecutPlayer project={trial?draft:base} cue={cue} from={trial?0:Math.max(0,take.start-.07)}
            to={trial?projectDuration(draft):take.end+.12}/>
          <div>
            <div className="sound-controls take-buttons">
              {group.takes.map((t,k)=><button className="btn small" key={k} data-testid="take-play" onClick={()=>select(index,k)}
                aria-pressed={!trial && audition===k}>{letter(k)} · {fmtTime(t.start)} {k===group.best && '★'}</button>)}
            </div>
            <p>{notes(take)}</p>
            <div className="sound-controls">
              <button className="btn small" data-testid="take-keep" aria-pressed={picks[index]===audition}
                disabled={!group.editable || trial} onClick={()=>keep(audition)}>{tx('Оставить {0}',letter(audition))}</button>
              <button className="btn small" data-testid="take-skip" aria-pressed={picks[index]===-1} onClick={()=>keep(-1)}>{tx('Оставить всё')}</button>
            </div>
          </div>
        </section>
      </div>}
    <footer>
      <div role="status">{stale ? tx('Монтаж изменился. Открой проверку заново.') :
        ranges.length ? tx('Ролик станет короче на {0} с',cutLength(ranges).toFixed(1)) :
        picks.some(i=>i>=0) ? tx('Слова попадают на границу склейки. Сними выбор с этой фразы.') : tx('Исходные фразы сохранены.')}</div>
      <button className="btn small" onClick={close}>{tx('Отмена')}</button>
      {group && <button className="btn small" data-testid="take-preview" disabled={stale || !ranges.length} onClick={preview}>
        {trial ? tx('К дублям') : tx('Смотреть сборку')}</button>}
      {group && <button className="btn primary" data-testid="take-apply" disabled={stale || !trial}
        onClick={apply}><Check size={16}/>{tx('Применить')}</button>}
    </footer>
  </dialog>;
}
