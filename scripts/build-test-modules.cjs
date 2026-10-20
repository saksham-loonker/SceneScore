const ts=require("typescript"),fs=require("fs"),path=require("path");
const root=path.resolve(__dirname,".."),out=path.join(root,".test-build");
const files=["audio/PlaybackEngine.ts","audio/pcm.ts","audio/CaptureEngine.ts","audio/pcm.worker.ts","SceneController.ts"];
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,"package.json"),'{"type":"module"}');
for(const file of files){
 const source=fs.readFileSync(path.join(root,"apps/web/src",file),"utf8");
 const result=ts.transpileModule(source,{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},
 transformers:{before:[context=>sourceFile=>ts.visitNode(sourceFile,function visit(node){
   if(ts.isImportDeclaration(node)&&ts.isStringLiteral(node.moduleSpecifier)&&node.moduleSpecifier.text.startsWith(".")){
     return ts.factory.updateImportDeclaration(node,node.modifiers,node.importClause,ts.factory.createStringLiteral(node.moduleSpecifier.text+".js"),node.attributes);
   }return ts.visitEachChild(node,visit,context);
 })]}});
 const target=path.join(out,file.replace(/\.ts$/,".js"));fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,result.outputText);
}
