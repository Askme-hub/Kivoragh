import {Capacitor,registerPlugin} from "@capacitor/core";
const plugin=registerPlugin("KivoraSecureSession");
export const secureSessionAvailable=Capacitor.getPlatform()==="android"&&Capacitor.isPluginAvailable("KivoraSecureSession");
// When native storage is unavailable, Supabase uses its original memory-only mode.
// If the native plugin fails, propagate the error rather than writing plaintext.
export const secureSessionStorage={
 async getItem(key){const result=await plugin.get({key});if(result.value==null)return null;if(typeof result.value!=="string")throw Error("Invalid secure session");return result.value},
 async setItem(key,value){await plugin.set({key,value})},
 async removeItem(key){await plugin.remove({key})}
};
