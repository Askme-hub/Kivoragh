import { VERIFICATION_ORANGE, VERIFICATION_CHECK_PATH } from "@/lib/verification-brand";

export function VerificationMark({size=16,className="",label}:{size?:number;className?:string;label?:string}){
 return <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 100 100" fill="none"
  className={`inline-block shrink-0 align-middle ${className}`} role={label?"img":undefined}
  aria-label={label} aria-hidden={label?undefined:true} focusable="false">
  <circle cx="50" cy="50" r="50" fill={VERIFICATION_ORANGE}/>
  <path d={VERIFICATION_CHECK_PATH} stroke="#FFFFFF" strokeWidth="8.8" strokeLinecap="round" strokeLinejoin="round"/>
 </svg>;
}
