import React from 'react';
import type {AppState,Command} from './contract';
import {I,IconButton} from './components';
import './notifications.css';
export interface NotificationPreview{id:string;app:string;title:string;body:string;icon:string|null;createdAt:number;expires:number;}
export function NotificationSurface({notification:n,run}:{notification:NotificationPreview;run:(name:Command,args?:unknown)=>Promise<unknown>}){return <section className="notification-preview" role="status" aria-live="polite"><div className="notification-icon">{n.icon?<img src={n.icon} alt=""/>:<I name="layers" size={22}/>}</div><div className="notification-copy"><small>{n.app}</small><strong title={n.title}>{n.title}</strong>{n.body&&<p title={n.body}>{n.body}</p>}</div><IconButton name="close" label="Dismiss notification preview" onClick={()=>void run('notifications.dismiss',{id:n.id})}/></section>;}
