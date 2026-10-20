import {createApp} from "./app";
const {app,deps,dispose}=createApp();
const server=app.listen(deps.cfg.port,deps.cfg.host,()=>console.log(`SceneScore: http://localhost:${deps.cfg.port}`));
async function close(){await dispose();server.close();}
process.once("SIGTERM",()=>void close());process.once("SIGINT",()=>void close());
