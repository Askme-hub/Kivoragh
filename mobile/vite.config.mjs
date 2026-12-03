import {defineConfig,loadEnv} from "vite";
import react from "@vitejs/plugin-react";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {copyFileSync,mkdirSync} from "node:fs";
const mobileDir=fileURLToPath(new URL(".",import.meta.url));
const repoDir=resolve(mobileDir,"..");
function publicKey(value){
  if(typeof value!=="string")return false;
  if(value.startsWith("sb_publishable_"))return true;
  try{return JSON.parse(Buffer.from(value.split(".")[1],"base64url").toString()).role==="anon";}catch{return false;}
}
function publicUrl(value){
  try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==="/";}catch{return false;}
}
export default defineConfig(({mode})=>{
  const root=loadEnv(mode,repoDir,"VITE_SUPABASE_");
  const local=loadEnv(mode,mobileDir,"VITE_KIVORA_SUPABASE_");
  const url=(local.VITE_KIVORA_SUPABASE_URL||root.VITE_SUPABASE_URL||"").trim();
  const key=(local.VITE_KIVORA_SUPABASE_PUBLISHABLE_KEY||root.VITE_SUPABASE_PUBLISHABLE_KEY||"").trim();
  if((url||key)&&(!publicUrl(url)||!publicKey(key)))throw Error("Mobile configuration must use an HTTPS project URL and a publishable/anon key only.");
  // Never expose other root environment variables to the mobile client.
  const publicDir=resolve(mobileDir,"public");
  mkdirSync(publicDir,{recursive:true});
  copyFileSync(resolve(repoDir,"public/icon-512.png"),resolve(publicDir,"kivora-icon.png"));
  return {plugins:[react()],root:mobileDir,base:"./",publicDir,
    define:{
      "import.meta.env.VITE_KIVORA_SUPABASE_URL":JSON.stringify(url),
      "import.meta.env.VITE_KIVORA_SUPABASE_PUBLISHABLE_KEY":JSON.stringify(key)
    }};
});
