import React,{useEffect,useRef,useState} from "react";
import {secureSessionAvailable} from "./secure-session";
import {UserRound,Eye,EyeOff,MailCheck,LogOut,Wallet,ShieldCheck,RefreshCw} from "lucide-react";
import {loginCustomer,registerEmail,requestRegistrationCode,registerPhone,resetEmail,requestRecoveryCode,resetPhonePassword,logout,accountDetails,requestPhoneCode,verifyPhoneCode} from "./auth";

function Loader({label="Loading"}){return <span className="spinner small" role="status" aria-label={label}/>}

function AuthForm(){
 const [mode,setMode]=useState("login"),[email,setEmail]=useState(""),[name,setName]=useState(""),[phone,setPhone]=useState(""),[password,setPassword]=useState(""),[referral,setReferral]=useState(""),[agree,setAgree]=useState(false),[show,setShow]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const [signupChallenge,setSignupChallenge]=useState(null),[signupCode,setSignupCode]=useState("");
 const [recoveryChallenge,setRecoveryChallenge]=useState(null),[recoveryCode,setRecoveryCode]=useState(""),[confirmPassword,setConfirmPassword]=useState("");
 const running=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 function changeMode(next){setMode(next);setPassword("");setShow(false);setError("");setMessage("");setSignupChallenge(null);setSignupCode("");setRecoveryChallenge(null);setRecoveryCode("");setConfirmPassword("")}
 async function submit(e){
  e.preventDefault();if(running.current)return;running.current=true;setBusy(true);setError("");setMessage("");
  try{
   if(mode==="login"){await loginCustomer(email,password);}
   else if(mode==="register"){
    const details={name,email,phone,password,referral,agree};
    let result;
    if(!email.trim()){
     if(!signupChallenge){
      const challenge=await requestRegistrationCode(details);
      if(alive.current){setSignupChallenge(challenge);setSignupCode("");setMessage("If registration is available for this number, an SMS code will be sent. It expires in five minutes.");}
      return;
     }
     result=await registerPhone(details,signupChallenge,signupCode);
    }else result=await registerEmail(details);
    if(alive.current&&!result.signedIn){setMode("confirm");setMessage("If confirmation is required, check your inbox and spam folder. Activate the account on Kivora's website, then return here to sign in.")}
   }else if(mode==="reset"){
    if(email.includes("@")){
     await resetEmail(email);
     if(alive.current)setMessage("If an account exists for this email, follow the recovery instructions sent to your inbox. Return here after changing your password.");
    }else if(!recoveryChallenge){
     const challenge=await requestRecoveryCode(email);
     if(alive.current){setRecoveryChallenge(challenge);setRecoveryCode("");setMessage("If this phone number has a verified account, an SMS code will be sent. It expires in five minutes.");}
    }else{
     await resetPhonePassword(email,recoveryChallenge,recoveryCode,password,confirmPassword);
     if(alive.current){changeMode("login");setMessage("Password updated. Sign in with your new password.");}
    }
   }
  }catch(e){if(alive.current)setError(e?.message||"Something went wrong. Try again.")}
  finally{running.current=false;if(alive.current){setBusy(false);if(mode!=="register")setPassword("");setShow(false)}}
 }
 return (
  <section className="auth-card">
   <div className="auth-brand"><img src="./kivora-icon.png" alt="Kivora"/></div>
   {mode==="confirm"?(
    <div className="auth-confirm">
     <MailCheck size={36}/>
     <h1>Check your email</h1>
     <p>{message}</p>
     <button type="button" className="primary auth-submit" onClick={()=>changeMode("login")}>Back to sign in</button>
    </div>
   ):(
    <>
     <h1>{mode==="register"?"Create your account":mode==="reset"?"Reset your password":"Welcome to Kivora"}</h1>
     <p className="auth-intro">{mode==="register"?"Join the same Kivora marketplace.":mode==="reset"?"Recover your account using a verified phone number or email.":"Sign in with your existing phone number or email and password."}</p>
     <form className="auth-form" onSubmit={submit}>
      {mode==="register"&&(
       <>
        <label>Full name<input required autoComplete="name" maxLength={80} value={name} onChange={e=>setName(e.target.value)} placeholder="Your full name"/></label>
        <label>Ghana phone number<input required type="tel" autoComplete="tel" maxLength={20} value={phone} disabled={busy} onChange={e=>{setPhone(e.target.value);setSignupChallenge(null);setSignupCode("");setMessage("")}} placeholder="024 123 4567"/></label>
       </>
      )}
      <label>{mode==="login"?"Phone number or email":mode==="register"?"Email address (optional)":"Phone number or email"}<input required={mode!=="register"} disabled={busy} type={mode==="register"?"email":"text"} autoComplete={mode==="register"?"email":"username"} maxLength={255} value={email} onChange={e=>{setEmail(e.target.value);setSignupChallenge(null);setSignupCode("");setRecoveryChallenge(null);setRecoveryCode("");setPassword("");setConfirmPassword("");setMessage("");setError("")}} placeholder={mode==="register"?"you@example.com":"024 123 4567 or email"}/></label>
      {(mode!=="reset"||recoveryChallenge)&&(
       <label>{mode==="reset"?"New password":"Password"}
        <span className="password-field">
         <input required type={show?"text":"password"} autoComplete={mode==="login"?"current-password":"new-password"} minLength={mode==="login"?1:8} maxLength={72} value={password} onChange={e=>setPassword(e.target.value)} placeholder={mode==="login"?"Enter password":"At least 8 characters"} disabled={busy}/>
         <button type="button" aria-label={show?"Hide password":"Show password"} onClick={()=>setShow(v=>!v)}>{show?<EyeOff size={20}/>:<Eye size={20}/>}</button>
        </span>
       </label>
      )}
      {mode==="reset"&&recoveryChallenge&&(
       <>
        <label>Confirm new password<input required type="password" autoComplete="new-password" minLength={8} maxLength={72} disabled={busy} value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)}/></label>
        <label>SMS verification code<input required inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" disabled={busy} value={recoveryCode} onChange={e=>setRecoveryCode(e.target.value.replace(/\D/g,""))}/></label>
        <button type="button" className="text-button" disabled={busy} onClick={()=>{setRecoveryChallenge(null);setRecoveryCode("");setPassword("");setConfirmPassword("");setMessage("");setError("")}}>Request a new code</button>
       </>
      )}
      {mode==="register"&&(
       <>
        <label>Referral code (optional)<input maxLength={16} autoComplete="off" value={referral} onChange={e=>setReferral(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,""))} placeholder="Enter referral code"/></label>
        <label className="auth-terms"><input type="checkbox" checked={agree} onChange={e=>setAgree(e.target.checked)}/><span>I accept Kivora's <a href="https://kivoragh.shop/terms" target="_blank" rel="noopener noreferrer">Terms</a> and <a href="https://kivoragh.shop/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</span></label>
       </>
      )}
      {mode==="register"&&!email.trim()&&signupChallenge&&(
       <>
        <label>SMS verification code<input required inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" disabled={busy} value={signupCode} onChange={e=>setSignupCode(e.target.value.replace(/\D/g,""))} placeholder="Six-digit code"/></label>
        <button type="button" className="text-button" disabled={busy} onClick={()=>{setSignupChallenge(null);setSignupCode("");setMessage("");setError("")}}>Request a new code</button>
       </>
      )}
      {mode==="login"&&<button type="button" className="text-button forgot" disabled={busy} onClick={()=>changeMode("reset")}>Forgot password?</button>}
      {error&&<p className="auth-error" role="alert">{error}</p>}
      {message&&<p className="auth-message" role="status">{message}</p>}
      <button className="primary auth-submit" type="submit" disabled={busy||(mode==="register"&&!agree)}>{busy&&<Loader label="Submitting"/>}{busy?"Please wait…":mode==="register"?(!email.trim()&&!signupChallenge?"Send SMS code":"Create account"):mode==="reset"?(email.includes("@")?"Send recovery email":recoveryChallenge?"Reset password":"Send SMS code"):"Sign in"}</button>
     </form>
     <button type="button" className="text-button auth-switch" disabled={busy} onClick={()=>changeMode(mode==="login"?"register":"login")}>{mode==="login"?"New to Kivora? Create an account":"Back to sign in"}</button>
     <p className="auth-footnote">Google/Apple sign-in is available on the <a href="https://kivoragh.shop/login" target="_blank" rel="noopener noreferrer">Kivora website</a>.</p>
    </>
   )}
  </section>
 );
}
function PhoneVerification({initialPhone,onVerified}){
 const [phone,setPhone]=useState(initialPhone),[challenge,setChallenge]=useState(null),[code,setCode]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(""),[cooldown,setCooldown]=useState(0);
 const lock=useRef(false);
 useEffect(()=>{if(!cooldown)return;const t=setTimeout(()=>setCooldown(n=>Math.max(0,n-1)),1000);return()=>clearTimeout(t)},[cooldown]);
 async function send(e){e.preventDefault();if(lock.current||cooldown)return;lock.current=true;setBusy(true);setError("");setMessage("");setChallenge(null);setCode("");
  try{const result=await requestPhoneCode(phone);setChallenge(result);setCooldown(60);setMessage("Enter the code sent to your phone. It expires in five minutes.");}catch(e){setError(e.message)}finally{lock.current=false;setBusy(false)}
 }
 async function verify(e){e.preventDefault();if(lock.current||!challenge)return;lock.current=true;setBusy(true);setError("");
  try{await verifyPhoneCode({...challenge,code});setChallenge(null);setCode("");setMessage("Phone verified.");onVerified();}catch(e){setError(e.message)}finally{lock.current=false;setBusy(false)}
 }
 return <section className="detail-panel"><h2>Verify phone number</h2><form className="auth-form" onSubmit={send}><label>Ghana phone number<input type="tel" autoComplete="tel" required maxLength={20} value={phone} disabled={busy||!!challenge} onChange={e=>setPhone(e.target.value)}/></label><button className="primary auth-submit" disabled={busy||cooldown>0}>{busy&&!challenge?<Loader/>:null}{cooldown?"Resend in "+cooldown+"s":challenge?"Resend code":"Send SMS code"}</button></form>
 {challenge&&<form className="auth-form" onSubmit={verify}><label>Verification code<input required inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,""))}/></label><button className="primary auth-submit" disabled={busy||code.length!==6}>{busy?<Loader/>:null}Verify code</button><button type="button" className="text-button" disabled={busy} onClick={()=>{setChallenge(null);setCode("");setMessage("")}}>Change number</button></form>}
 {message&&<p className="auth-message" role="status">{message}</p>}{error&&<p className="auth-error" role="alert">{error}</p>}</section>;
}

function SignedIn({user}){
 const [data,setData]=useState(null),[loading,setLoading]=useState(true),[revision,retry]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=useRef(false);
 useEffect(()=>{
  const controller=new AbortController();setData(null);setLoading(true);
  const timer=setTimeout(()=>{controller.abort();setLoading(false);setData({profileError:true,balanceError:true})},20000);
  accountDetails(user.id,controller.signal).then(value=>{if(!controller.signal.aborted)setData(value)}).catch(()=>{if(!controller.signal.aborted)setData({profileError:true,balanceError:true})}).finally(()=>{clearTimeout(timer);if(!controller.signal.aborted)setLoading(false)});
  return()=>{clearTimeout(timer);controller.abort()};
 },[user.id,revision]);
 const name=data?.profile?.display_name||user.user_metadata?.display_name||"Kivora shopper";
 async function signOut(){
  if(lock.current)return;lock.current=true;setBusy(true);setError("");
  try{await logout()}catch(e){setError(e.message);setBusy(false);lock.current=false}
 }
 return (
  <>
   <section className="detail-panel account auth-signed">
    <div className="account-avatar"><UserRound size={28}/></div>
    <p>Welcome back</p>
    <h1>{name}</h1>
    <p className="auth-email">{user.email?.endsWith("@phone.kivora.shop")?(data?.profile?.phone||"Phone account"):user.email}</p>
    {loading?<p className="auth-status"><Loader/> Checking profile…</p>:data?.profileError?<button className="text-button" onClick={()=>retry(n=>n+1)}><RefreshCw size={14}/> Retry profile</button>:<p className="auth-status"><ShieldCheck size={17}/>{data?.profile?.phone_verified_at?"Phone verified":"Phone verification required for applicable account features"}</p>}
   </section>
   {!loading&&!data?.profileError&&<PhoneVerification initialPhone={data?.profile?.phone||""} onVerified={()=>retry(n=>n+1)}/>}
   <section className="detail-panel auth-wallet">
    <h2><Wallet size={19}/> Store credit</h2>
    {loading?<div className="skeleton-line price-line shimmer" role="status" aria-label="Checking credit"/>:data?.balanceError?<button className="text-button" onClick={()=>retry(n=>n+1)}>Balance unavailable · Retry</button>:<strong>{Number.isFinite(data?.balance)?"GH₵ "+data.balance.toFixed(2):"Unavailable"}</strong>}
    <p>Promotional credit. Not withdrawable or transferable.</p>
   </section>
   <section className="detail-panel">
    {error&&<p className="auth-error" role="alert">{error}</p>}
    <button className="auth-logout" disabled={busy} onClick={signOut}>{busy?<Loader label="Signing out"/>:<LogOut size={18}/>} {busy?"Signing out…":"Sign out"}</button>
    <p className="auth-footnote">{secureSessionAvailable?"Sign-in can be restored using Android secure storage.":"Sign-in lasts while this app process is open."} Cart and wishlist are still stored on this device, not synced to your account.</p>
   </section>
  </>
 );
}
export default function AccountPanel({auth}){
 if(auth.loading)return <section className="auth-card auth-confirm"><Loader label="Checking sign-in"/><p>Checking your account…</p></section>;
 return auth.user?<SignedIn key={auth.user.id} user={auth.user}/>:<AuthForm/>;
}
