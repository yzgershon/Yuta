import type {DarchState} from './darch';
export function darchClock(darch:DarchState|undefined,now:number):number|null{
 const session=darch?.snapshot?.focus?.session;
 if(!darch||!['connected','offline'].includes(darch.status)||session?.status!=='running'||!Number.isFinite(session.endsAt))return null;
 const offset=Number.isFinite(darch.clockOffset)?darch.clockOffset:0;
 const remaining=Math.ceil((session.endsAt-now-offset)/1000);
 return remaining>0?remaining:null;
}
