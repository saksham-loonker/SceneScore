import {useEffect,useState,useSyncExternalStore} from "react";
import {SceneController} from "../SceneController";
export function useSceneSession(){
 const [controller]=useState(()=>new SceneController());
 const info=useSyncExternalStore(controller.subscribe,controller.snapshot);
 useEffect(()=>{void controller.init();const stop=()=>controller.stop();window.addEventListener("pagehide",stop);
   return()=>{window.removeEventListener("pagehide",stop);controller.stop();};},[controller]);
 return {controller,info};
}
