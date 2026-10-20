import {defineConfig,loadEnv} from "vite";
import react from "@vitejs/plugin-react";
import {fileURLToPath} from "url";
const workspace=fileURLToPath(new URL("../..",import.meta.url));
export default defineConfig(({mode})=>{
 const env=loadEnv(mode,workspace,"");
 return {plugins:[react()],resolve:{preserveSymlinks:true},
 optimizeDeps:{include:["react","react-dom/client","react/jsx-runtime","@scenescore/shared"]},
 server:{port:5173,strictPort:true,host:"127.0.0.1",
 proxy:{"/api":{target:"http://127.0.0.1:"+(process.env.PORT||env.PORT||"3001"),changeOrigin:true}}},
 build:{outDir:"dist",emptyOutDir:true}};
});
