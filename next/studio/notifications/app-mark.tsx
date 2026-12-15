import React from 'react';
import type {AppName} from './samples';

export function AppMark({app}:{app:AppName}){
  if(app==='Messages')return <svg aria-hidden="true" className="app-mark" viewBox="0 0 32 32" fill="none">
    <path fill="#6da9ff" d="M11.2 4.8h9.5c5.4 0 9 3.6 9 8.6 0 5.1-3.9 8.4-9 8.4h-9.5a8.5 8.5 0 0 1 0-17Z"/>
    <path fill="#357dfa" d="M3.6 13.8a6.4 6.4 0 0 1 6.5-6.3h12c4.4 0 7.3 3 7.3 7.6 0 5.5-3.5 9-8.8 9h-1.4l-.1 3.4c0 1.1-1.1 1.7-2 1.1l-6.4-4.9c-4.6-.8-7.1-4-7.1-8.9z"/>
    <path fill="#1954c5" d="M9.7 7.5h12.8c2.8 0 5 1.2 6.3 3.5H9.6c-1.6 0-2.8.5-3.8 1.5.2-2.8 1.7-5 3.9-5z"/>
  </svg>;
  if(app==='WhatsApp')return <svg aria-hidden="true" className="app-mark" viewBox="0 0 32 32" fill="none">
    <path fill="#44d38a" d="M16.1 3.2A12.7 12.7 0 0 0 5.2 22.3L3.3 29l6.9-1.8A12.7 12.7 0 1 0 16.1 3.2Z"/>
    <path fill="#0e3928" d="M12.3 9.3c-.4-.8-.8-.8-1.2-.8h-.9c-.4 0-.8.2-1.1.6-.6.6-1.3 1.6-1.3 3.1s1.2 3.3 1.5 3.8c.4.5 2.7 4.1 6.6 5.7 3.5 1.5 4.1 1.1 4.9.9.8-.3 2.4-1.2 2.7-2.2.4-1 .4-1.8.2-2-.1-.2-.5-.3-1-.6l-2.7-1.3c-.4-.2-.7-.2-1 .3l-1.2 1.5c-.2.3-.5.3-.9.1-1.1-.5-2.2-1.1-3.1-1.9-.8-.7-1.5-1.5-2.1-2.4-.2-.4 0-.5.1-.7l.6-.7.4-.7c.1-.2.1-.5 0-.7z"/>
  </svg>;
  return <svg aria-hidden="true" className="app-mark" viewBox="0 0 32 32" fill="none">
    <path fill="#65a1ff" d="M3 9v16c0 1.1.9 2 2 2h3.8V13.6z"/><path fill="#64bd85" d="M29 9v16c0 1.1-.9 2-2 2h-3.8V13.6z"/>
    <path fill="#f2857f" d="m4.1 6.2 4.7 1.7L16 13.3l7.2-5.4 4.6-1.7L29 10l-13 9.7L3 10z"/>
    <path fill="#ce5e65" d="M3 9.4V8.3c0-2.1 2.3-3.2 4-2l1.8 1.4v6z"/><path fill="#f4c56d" d="M29 9.4V8.3c0-2.1-2.3-3.2-4-2l-1.8 1.4v6z"/>
  </svg>;
}
