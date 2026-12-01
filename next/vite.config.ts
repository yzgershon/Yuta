import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({command})=>({base:'./',plugins:[react(),...(command==='serve'?[{name:'development-csp',transformIndexHtml:{order:'pre' as const,handler:(html:string)=>html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/,'')}}]:[])],server:{host:'127.0.0.1',port:5194,strictPort:true},build:{outDir:'dist'}}));
