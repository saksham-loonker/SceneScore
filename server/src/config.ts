import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import { DEFAULT_APP_CONFIG, requireMinConfig, type AppConfig, type LicenceMode } from "@scenescore/shared";
export const ROOT = path.resolve(__dirname,"../..");
dotenv.config({path:path.join(ROOT,".env")});
export interface ServerConfig extends AppConfig {
 host:string;port:number;webOrigin:string;openRouterApiKey:string;openRouterBaseUrl:string;openRouterModel:string;
 sttProvider:"local-whisper"|"openrouter"|"compatible";whisperModel:string;whisperModelDir:string;whisperPython:string;
 whisperDevice:string;whisperComputeType:string;whisperCpuThreads:number;whisperStartupTimeoutMs:number;
 sttBaseUrl:string;sttApiKey:string;sttModel:string;sttLanguage:string;sttTimeoutMs:number;llmTimeoutMs:number;
 sessionIdleTtlMs:number;catalogueManifest:string;catalogueLicenceMode:LicenceMode;logLevel:string;
}
const str=(n:string,d:string)=>process.env[n]||d;
const num=(n:string,d:number)=> {const raw=process.env[n];if(!raw)return d;const v=Number(raw);if(!Number.isFinite(v))throw new Error(`Invalid ${n}`);return v;};
const local=(v:string)=>path.resolve(ROOT,v);
let cached:ServerConfig|undefined;
export function config():ServerConfig {
 if(cached)return cached;
 const app={...DEFAULT_APP_CONFIG};
 const names:Record<keyof AppConfig,string>={moodIntervalMs:"MOOD_INTERVAL_MS",transcriptWindowMs:"TRANSCRIPT_WINDOW_MS",transcriptMaxChars:"TRANSCRIPT_MAX_CHARS",confidenceThreshold:"CONFIDENCE_THRESHOLD",confirmationsRequired:"CONFIRMATIONS_REQUIRED",confirmationMaxGapMs:"CONFIRMATION_MAX_GAP_MS",recommendationMaxAgeMs:"RECOMMENDATION_MAX_AGE_MS",minTrackDurationMs:"MIN_TRACK_DURATION_MS",crossfadeMs:"CROSSFADE_MS",defaultVolume:"DEFAULT_VOLUME"};
 for(const k of Object.keys(names) as (keyof AppConfig)[]) app[k]=num(names[k],app[k]);
 const venv=local(process.platform==="win32"?".venv/Scripts/python.exe":".venv/bin/python");
 const python=str("WHISPER_PYTHON",fs.existsSync(venv)?venv:(process.platform==="win32"?"python":"python3"));
 const c:ServerConfig={...app,host:str("HOST","127.0.0.1"),port:num("PORT",3001),webOrigin:str("WEB_ORIGIN","http://localhost:5173"),
 openRouterApiKey:str("OPENROUTER_API_KEY",""),openRouterBaseUrl:str("OPENROUTER_BASE_URL","https://openrouter.ai/api/v1"),
 openRouterModel:str("OPENROUTER_MODEL","nvidia/nemotron-3.5-super-vl:free"),sttProvider:str("STT_PROVIDER","local-whisper") as ServerConfig["sttProvider"],
 whisperModel:str("WHISPER_MODEL","tiny"),whisperModelDir:local(str("WHISPER_MODEL_DIR","models/whisper-tiny")),
 whisperPython:python.includes("/")||python.includes("\\")?local(python):python,
 whisperDevice:str("WHISPER_DEVICE","cpu"),whisperComputeType:str("WHISPER_COMPUTE_TYPE","int8"),
 whisperCpuThreads:num("WHISPER_CPU_THREADS",2),whisperStartupTimeoutMs:num("WHISPER_STARTUP_TIMEOUT_MS",60000),
 sttBaseUrl:str("STT_BASE_URL","https://openrouter.ai/api/v1"),sttApiKey:str("STT_API_KEY",""),sttModel:str("STT_MODEL","openai/whisper-large-v3"),sttLanguage:str("STT_LANGUAGE",""),
 sttTimeoutMs:num("STT_TIMEOUT_MS",12000),llmTimeoutMs:num("LLM_TIMEOUT_MS",12000),sessionIdleTtlMs:num("SESSION_IDLE_TTL_MS",60000),
 catalogueManifest:local(str("CATALOGUE_MANIFEST","catalogue/manifest.json")),catalogueLicenceMode:str("CATALOGUE_LICENCE_MODE","cc0-only") as LicenceMode,logLevel:str("LOG_LEVEL","info")};
 validateConfig(c);return cached=c;
}
export function validateConfig(c:ServerConfig) {
 requireMinConfig(c);
 if(c.host!=="127.0.0.1"&&c.host!=="::1")throw new Error("HOST must be loopback");
 for(const k of ["port","whisperCpuThreads","whisperStartupTimeoutMs","sttTimeoutMs","llmTimeoutMs","sessionIdleTtlMs","transcriptWindowMs","transcriptMaxChars"] as const)
   if(!Number.isInteger(c[k])||c[k]<=0)throw new Error(`Invalid ${k}`);
 if(c.port>65535||c.defaultVolume<0||c.defaultVolume>1)throw new Error("Configuration out of range");
 if(c.transcriptMaxChars>8000||c.transcriptWindowMs>120000)throw new Error("Transcript memory caps cannot exceed 8,000 characters or 120 seconds");
 if(!["local-whisper","openrouter","compatible"].includes(c.sttProvider)||!["cc0-only","cc0-and-cc-by"].includes(c.catalogueLicenceMode))throw new Error("Invalid provider or licence mode");
 if(!["tiny","tiny.en"].includes(c.whisperModel)||c.whisperDevice!=="cpu"||!["int8","float32"].includes(c.whisperComputeType))throw new Error("Unsupported local Whisper preset");
 if(c.whisperModel==="tiny.en"&&c.sttLanguage&&! ["en"].includes(c.sttLanguage))throw new Error("tiny.en only supports English");
 if(c.sttLanguage&&!/^[a-z]{2,3}$/.test(c.sttLanguage))throw new Error("STT_LANGUAGE must be an ISO language code or empty");
 for(const k of ["openRouterBaseUrl","sttBaseUrl","webOrigin"] as const) {
   const u=new URL(c[k]);if(!["http:","https:"].includes(u.protocol)||u.username||u.password||u.search||u.hash)throw new Error(`Invalid ${k}`);
 }
 if(c.confidenceThreshold<0.8||c.confirmationMaxGapMs>35000||c.recommendationMaxAgeMs>40000)throw new Error("Stability limits cannot be weakened");
}
