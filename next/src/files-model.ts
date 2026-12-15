export interface LocalFile {id:string;name:string;size:number;modified:number;folder?:boolean;photo?:boolean;location:string;}
export interface ExplorerWindow {id:string;title:string;path:string;}
export interface FolderContents extends ExplorerWindow {parent:string|null;items:LocalFile[];}
interface Responses {photos:LocalFile[];recent:LocalFile[];addPhotos:string[];windows:ExplorerWindow[];browse:FolderContents;copy:{name:string;folder:string};open:void;reveal:void;thumbnail:string|null;}
export type FilesRequest=<K extends keyof Responses>(name:K,args?:{id?:string;from?:string;to?:string})=>Promise<Responses[K]>;
export async function filesRequest<K extends keyof Responses>(name:K,args?:{id?:string;from?:string;to?:string}){
  if(!window.notch?.files)throw Error('Open Files in the Windows app to browse your computer.');
  return window.notch.files(name,args);
}
export function fileError(e:unknown){return e instanceof Error?e.message.replace(/^Error invoking remote method .*?: (?:Error: )?/,''):'Files could not complete this action.';}
