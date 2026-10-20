const {spawnSync}=require("child_process"),path=require("path"),fs=require("fs");
const root=path.resolve(__dirname,".."),venv=path.join(root,".venv"),python=path.join(venv,process.platform==="win32"?"Scripts/python.exe":"bin/python");
function run(executable,args){const result=spawnSync(executable,args,{cwd:root,stdio:"inherit",shell:false,windowsHide:true});
 if(result.error)throw new Error("Could not start "+executable+": "+result.error.code);
 if(result.status!==0)process.exit(result.status||1);}
try{
 const action=process.argv[2];
 if(action==="setup"){
   run(process.env.PYTHON||(process.platform==="win32"?"python":"python3"),["-m","venv",venv]);
   run(python,["-m","pip","install","-r",path.join(root,"tools/stt/requirements.lock.txt")]);
 }else{
   if(!fs.existsSync(python))throw new Error("Run npm run setup:python first");
   const script=action==="model"?"download_model.py":action==="test"?"test_worker.py":null;
   if(!script)throw new Error("Unknown Python tool");
   run(python,[path.join(root,"tools/stt",script),...process.argv.slice(3)]);
 }
}catch(error){console.error(error.message);process.exitCode=1;}
