import React, {useEffect, useRef, useState} from 'react';
import {Activity, ArrowLeft, Check, CheckCheck, ChevronRight, CircleHelp, FileCode2, Files, GitBranch} from 'lucide-react';
import {GatedSpaceMark} from '../../src/gatedspace-mark';
import './sessions.css';

type Status = 'Needs input' | 'Running' | 'Ready';
type Session = {
  id: string;
  title: string;
  provider: 'Claude' | 'Codex';
  status: Status;
  age: string;
  summary: string;
  files: string[];
};

const sessions: Session[] = [
  {id: 'wallpaper', title: 'Wallpaper picker', provider: 'Claude', status: 'Needs input', age: 'Now', summary: 'Which fit should the wallpaper preview use?', files: ['Wallpaper.tsx']},
  {id: 'clipboard', title: 'Clipboard search', provider: 'Codex', status: 'Running', age: '1m', summary: 'Checking how quickly a saved clip appears as you type.', files: ['Clipboard.tsx', 'search.test.ts']},
  {id: 'shortcuts', title: 'Keyboard shortcuts', provider: 'Claude', status: 'Ready', age: '8m', summary: 'Added three shortcuts and checked them in the command menu.', files: ['shortcuts.ts', 'Commands.tsx', 'shortcuts.test.ts']},
  {id: 'theme', title: 'Theme settings', provider: 'Codex', status: 'Ready', age: '12m', summary: 'Fixed the accent swatches so the selected color stays visible.', files: ['Appearance.tsx', 'appearance.css']}
];

function StatusMark({status}: {status: Status}) {
  const Icon = status === 'Needs input' ? CircleHelp : status === 'Running' ? Activity : CheckCheck;
  return <span className="ys-status" data-state={status}><Icon size={12} aria-hidden="true"/>{status}</span>;
}

function ProviderMark({provider}: {provider: Session['provider']}) {
  return <span className="ys-provider" data-provider={provider} aria-hidden="true"><i/></span>;
}

export function Sessions() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');
  const [showFiles, setShowFiles] = useState(false);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const restore = useRef<string | null>(null);
  const filter = useRef<HTMLButtonElement>(null);
  const selected = sessions.find(item => item.id === selectedId);
  const stateOf = (item: Session) => item.id === 'wallpaper' && answer ? 'Running' : item.status;
  const waiting = sessions.filter(item => stateOf(item) === 'Needs input');

  useEffect(() => {
    if (selectedId) {
      back.current?.focus({preventScroll: true});
    } else if (restore.current) {
      (rows.current.get(restore.current) || filter.current)?.focus({preventScroll: true});
      restore.current = null;
    }
  }, [selectedId]);

  function closeDetail() {
    restore.current = selectedId;
    setSelectedId(null);
    setShowFiles(false);
  }

  if (selected) {
    const answered = selected.id === 'wallpaper' && !!answer;
    return <section className="ys-panel ys-detail" aria-label="Session details" onKeyDown={event => {
      if (event.key === 'Escape') {event.preventDefault(); closeDetail();}
    }}>
      <div className="ys-heading">
        <button ref={back} className="ys-back" onClick={closeDetail}><ArrowLeft size={15}/>Sessions</button>
        <StatusMark status={stateOf(selected)}/>
      </div>
      <div className="ys-detail-scroll">
        <div className="ys-detail-title"><ProviderMark provider={selected.provider}/><div><small>{selected.provider} · GatedSpace</small><h3>{selected.title}</h3></div></div>
        <p className="ys-summary" role="status">{answered ? `Using “${answer}” for the wallpaper preview.` : selected.summary}</p>
        {stateOf(selected) === 'Needs input' && <div className="ys-options">{['Fill screen', 'Fit entire image'].map(choice =>
          <button key={choice} onClick={() => setAnswer(choice)}>{choice}<ChevronRight size={13}/></button>)}</div>}
        {answered && <p className="ys-answered"><Check size={13}/>Answered in preview</p>}
        <button className="ys-files-toggle" aria-expanded={showFiles} onClick={() => setShowFiles(!showFiles)}>
          <Files size={14}/>{selected.files.length} changed {selected.files.length === 1 ? 'file' : 'files'}<ChevronRight size={13}/>
        </button>
        {showFiles && <ul className="ys-files">{selected.files.map(file => <li key={file}><FileCode2 size={14}/>{file}</li>)}</ul>}
      </div>
    </section>;
  }

  return <section className="ys-panel" aria-label="Agent sessions">
    <header className="ys-heading">
      <div className="ys-heading-title"><GatedSpaceMark size={20}/><h2>Sessions</h2><span>{sessions.length}</span></div>
      <button ref={filter} className="ys-filter" aria-label="Filter sessions needing input" aria-pressed={attentionOnly} onClick={() => setAttentionOnly(!attentionOnly)}>
        <CircleHelp size={13}/>Needs input <b>{waiting.length}</b>
      </button>
    </header>
    <div className="ys-list">
      {(attentionOnly ? waiting : sessions).map(item =>
        <button className="ys-row" key={item.id} ref={node => {if (node) rows.current.set(item.id, node); else rows.current.delete(item.id);}}
          aria-label={`Open ${item.title}, ${item.provider}, ${stateOf(item)}`} onClick={() => setSelectedId(item.id)}>
          <ProviderMark provider={item.provider}/><div className="ys-row-name"><strong>{item.title}</strong><small>{item.provider}</small></div>
          <StatusMark status={stateOf(item)}/><time>{item.age}</time><ChevronRight className="ys-next" size={14}/>
        </button>)}
      {attentionOnly && !waiting.length && <div className="ys-clear"><GitBranch size={21}/><p>All caught up</p><button onClick={() => setAttentionOnly(false)}>Show all sessions</button></div>}
    </div>
  </section>;
}
