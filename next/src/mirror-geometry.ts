// Phone mirror framing. Pure functions, no DOM or React, so the notch shell and tests can use them directly.
// All sizes are CSS layout px (before the island's scale transform). The frame around the native video is the video
// size plus FRAME_PAD on each side, so the frame always has the video's exact aspect ratio: no stretching, no cropping,
// and at most a sub-pixel letterbox from scrcpy (whose background colour matches the frame).

export type Size={width:number;height:number};
export type MirrorMode='beside'|'below';
export interface MirrorFit{mode:MirrorMode;video:Size;frame:Size;rail:number}
type MirrorLike={phase:string;video?:Size|null}|null|undefined;

// Keep in sync with mirror.css (--mirror-pad, --mirror-gap, --mirror-bar, rail width).
export const FRAME_PAD=5,GAP=12,BAR=40,RAIL=160,RAIL_MAX=208;
// Until the first frame reports its real size: a typical phone held upright (e.g. 1080x2340).
export const DEFAULT_ASPECT=9/19.5;
// Notch sizing. The video is never taller than VIDEO_MAX in the notch; the widget can be resized freely.
export const VIDEO_MAX=480;
export const SETUP={top:{width:640,height:350},side:{width:400,height:520}} as const;
// Island chrome around .mirror-panel measured on preview.9 (header row + 16 px insets). Pass the real values if they change.
export const CHROME={top:{x:32,y:75},side:{x:32,y:102}} as const;
export const TOP_MAX_WIDTH=640,TOP_MIN_WIDTH=480,SIDE_WIDTH=400;

const area=(s:Size)=>s.width*s.height;
// A layout must show a clearly larger picture (6 %) to win over the default toolbar-below layout.
const clearlyLarger=(a:Size,b:Size)=>area(a)>area(b)*1.06;

export function videoAspect(video?:Size|null):number|null{
 if(!video||!Number.isFinite(video.width)||!Number.isFinite(video.height)||video.width<16||video.height<16)return null;
 const aspect=video.width/video.height;
 return aspect>=1/8&&aspect<=8?aspect:null;
}
/** Aspect of the running session's video; the portrait default while starting or before the first frame. */
export function mirrorAspect(mirror:MirrorLike):number{
 return videoAspect(mirror&&(mirror.phase==='live'||mirror.phase==='starting')?mirror.video:null)??DEFAULT_ASPECT;
}
/** Largest whole-pixel size with this aspect inside width x height. */
export function fitAspect(aspect:number,width:number,height:number):Size{
 if(!(aspect>0)||!(width>=1)||!(height>=1))return {width:0,height:0};
 const w=Math.floor(Math.min(width,height*aspect)+1e-6);
 return {width:w,height:Math.min(Math.floor(height+1e-6),Math.round(w/aspect))};
}

/**
 * Lays out the live view inside the panel. 'beside': a rail of controls next to the frame (upright phones in wide or
 * square spaces). 'below': a toolbar under the frame (landscape video, tall spaces). The mode depends only on the panel
 * size and aspect (never on the measured toolbar), so it cannot oscillate. `bar` is the toolbar's measured height in
 * 'below' mode (it grows when an alert wraps under it).
 */
export function mirrorFit(panel:Size,aspect:number,bar:number=BAR):MirrorFit{
 const pad=2*FRAME_PAD;
 const beside=fitAspect(aspect,panel.width-RAIL-GAP-pad,panel.height-pad);
 const nominal=fitAspect(aspect,panel.width-pad,panel.height-BAR-GAP-pad);
 const mode:MirrorMode=clearlyLarger(beside,nominal)?'beside':'below';
 const video=mode==='beside'?beside:fitAspect(aspect,panel.width-pad,panel.height-Math.max(BAR,bar)-GAP-pad);
 const frame={width:video.width+pad,height:video.height+pad};
 const rail=mode==='beside'?Math.max(RAIL,Math.min(RAIL_MAX,Math.floor(panel.width-GAP-frame.width))):Math.floor(panel.width);
 return {mode,video,frame,rail};
}

/**
 * Preferred island size while Phone mirror is open in the notch. Setup phases keep today's sizes; starting/live size
 * the island around the video so no empty letterbox or empty rail remains. `maxWidth`/`maxHeight` are the island
 * limits in the same unscaled px (e.g. viewportHeight/scale-16). The result is consistent with mirrorFit for the
 * resulting panel (island minus chrome).
 */
export function mirrorNotchSize(mirror:MirrorLike,{side,chrome,maxWidth=Infinity,maxHeight=Infinity}:{side:boolean;chrome?:{x:number;y:number};maxWidth?:number;maxHeight?:number}):Size{
 const setup=side?SETUP.side:SETUP.top;
 if(!mirror||(mirror.phase!=='live'&&mirror.phase!=='starting'))return {width:Math.min(setup.width,maxWidth),height:Math.min(setup.height,maxHeight)};
 const c=chrome||(side?CHROME.side:CHROME.top),aspect=mirrorAspect(mirror),pad=2*FRAME_PAD;
 const widest=Math.min(side?SIDE_WIDTH:TOP_MAX_WIDTH,maxWidth),narrowest=Math.min(side?SIDE_WIDTH:TOP_MIN_WIDTH,widest),panelWidth=widest-c.x;
 const fitIsland=(panel:Size)=>({width:side?widest:Math.max(narrowest,Math.min(widest,Math.ceil(panel.width+c.x))),height:Math.ceil(panel.height+c.y)});
 const besideVideo=fitAspect(aspect,panelWidth-RAIL-GAP-pad,Math.min(VIDEO_MAX,maxHeight-c.y-pad));
 const belowVideo=fitAspect(aspect,panelWidth-pad,Math.min(VIDEO_MAX,maxHeight-c.y-pad-GAP-BAR));
 const beside=fitIsland({width:RAIL+GAP+besideVideo.width+pad,height:besideVideo.height+pad});
 const below=fitIsland({width:belowVideo.width+pad,height:belowVideo.height+pad+GAP+BAR});
 const pick=clearlyLarger(besideVideo,belowVideo)?beside:clearlyLarger(belowVideo,besideVideo)?below:area(beside)<=area(below)?beside:below;
 return {width:pick.width,height:Math.min(pick.height,maxHeight)};
}

/**
 * Detached widget size that wraps the video with the toolbar under it. `window` is the widget's inner size and `panel`
 * the mirror panel's current size (their difference is the widget chrome). `keepLong` keeps the video's long side
 * across a rotation, as scrcpy's own window does; without it the current best fit is wrapped (shrink only).
 */
export function mirrorWidgetSize(aspect:number,window:Size,panel:Size,keepLong:number|null=null,bar:number=BAR):Size{
 const chrome={x:window.width-panel.width,y:window.height-panel.height};
 const current=mirrorFit(panel,aspect,bar).video;
 const long=keepLong&&keepLong>0?keepLong:Math.max(current.width,current.height);
 const video=aspect<1?{width:long*aspect,height:long}:{width:long,height:long/aspect};
 return {width:Math.round(video.width+2*FRAME_PAD+chrome.x),height:Math.round(video.height+2*FRAME_PAD+GAP+Math.max(BAR,bar)+chrome.y)};
}
