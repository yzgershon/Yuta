import {useEffect} from 'react';
import {bridge} from './bridge';
import type {AppState,Command} from './contract';
import {MirrorPanel} from './mirror';

type Props = {state:AppState; run:(name:Command,args?:unknown)=>Promise<unknown>; detached?:boolean; onWirelessSetupChange?:(open:boolean)=>void};

export function MirrorSurface(props:Props) {
  useEffect(() => {
    let mounted = true, presented = false;
    queueMicrotask(() => {
      if (!mounted) return;
      presented = true;
      void bridge.command('mirror.present',{value:true});
    });
    return () => {
      mounted = false;
      if (presented) void bridge.command('mirror.present',{value:false});
    };
  }, []);
  return <MirrorPanel {...props}/>;
}
