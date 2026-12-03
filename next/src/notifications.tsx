import React from 'react';
import type {AppState,Command} from './contract';
import {ConnectionNotice} from './connection-notice';
import {I,IconButton} from './components';
import './notifications.css';
export interface NotificationPreview{id:string;app:string;title:string;body:string;icon:string|null;createdAt:number;expires:number;}
export function notificationDetail(access:AppState['notificationAccess']){
 if(access?.status==='package-required')return 'Available after installing the signed app.';
 if(access?.status==='denied')return 'Permission is off in Windows notification access settings.';
 if(access?.status==='permission-required')return 'Allow Windows notification access to show new previews.';
 if(access?.suppression==='do-not-disturb')return 'Windows Do Not Disturb is on. New previews resume when Windows allows notifications.';
 if(access?.suppression==='windows-policy-unavailable')return 'Windows notification preferences could not be checked. Previews are paused.';
 if(access?.previewAllowed===false)return 'Windows is keeping notifications quiet right now. Previews are paused.';
 if(access?.status==='unavailable')return 'Windows notification access is temporarily unavailable.';
 if(access?.windowsMode==='unsupported')return 'Uses Windows\u2019 basic notification check. This Windows version cannot report its separate Do Not Disturb state.';
 if(access?.enabled&&access.status==='allowed'&&access.previewAllowed&&(access.windowsMode==='priority-only'||access.windowsMode==='alarms-only'))return 'Windows Do Not Disturb is on. New notifications appear briefly in the notch.';
 return 'Show new notifications briefly, including while hidden until hover. Contents are never saved.';
}
export function NotificationSurface({notification:n,caller,run}:{notification:NotificationPreview;caller?:string|null;run:(name:Command,args?:unknown)=>Promise<unknown>}){
 if(caller)return <ConnectionNotice call label={n.app+' \u00b7 Incoming call'} title={caller} dismiss={()=>void run('notifications.dismiss',{id:n.id})}/>;
 return <section className="notification-preview" role="status" aria-live="polite"><div className="notification-icon">{n.icon?<img src={n.icon} alt=""/>:<I name="layers" size={22}/>}</div><div className="notification-copy"><small>{n.app}</small><strong title={n.title}>{n.title}</strong>{n.body&&<p title={n.body}>{n.body}</p>}</div><IconButton name="close" label="Dismiss notification preview" onClick={()=>void run('notifications.dismiss',{id:n.id})}/></section>;}
