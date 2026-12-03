import React from 'react';
import {createRoot} from 'react-dom/client';
import {App} from '../src/ui';
import '../src/style.css';
import '../src/refined.css';

const root=createRoot(document.getElementById('root')!);
export function renderShell(refined:boolean){
  root.render(<App refined={refined}/>);
}
