// Vite's production pipeline with TypeScript's in-process compiler.
// Avoids an external esbuild process; the app still builds and serves through Vite.
import {build} from "vite";
import ts from "typescript";
import path from "node:path";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../apps/web");
function typescript(){
 return {name:"scenescore-typescript",enforce:"pre",transform(code,id){
   const filename=id.split("?")[0];
   if(!/\.[cm]?[jt]sx?$/.test(filename))return;
   code=code.replaceAll("process.env.NODE_ENV",'"production"');
   if(filename.includes("node_modules"))return {code,map:null};
   const result=ts.transpileModule(code,{fileName:filename,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,
     jsx:ts.JsxEmit.ReactJSX,sourceMap:true,isolatedModules:true}});
   return {code:result.outputText,map:result.sourceMapText};
 }};
}
await build({root,configFile:false,esbuild:false,resolve:{preserveSymlinks:true},plugins:[typescript()],
 worker:{format:"es",plugins:()=>[typescript()]},build:{outDir:"dist",emptyOutDir:true,minify:false,sourcemap:true}});
