import React,{useEffect,useRef,useState} from "react";
import {UserRound,Eye,EyeOff,MailCheck,LogOut,Wallet,ShieldCheck,RefreshCw} from "lucide-react";
import {loginEmail,registerEmail,resetEmail,logout,accountDetails} from "./auth";

function Loader({label="Loading"}){return <span className="spinner small" role="status" aria-label={label}/>}

function AuthForm(){
 const [mode,setMode]=useState("login"),[email,setEmail]=useState(""),[name,setName]=useState(""),[phone,setPhone]=useState(""),[password,setPassword]=useState(""),[referral,setReferral]=useState(""),[agree,setAgree]=useState(false),[show,setShow]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const running=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 function changeMode(next){setMode(next);setPassword("");setShow(false);setError("");setMessage("")}
 async function submit(e){
  e.preventDefault();if(running.current)return;running.current=true;setBusy(true);setError("");setMessage("");
  try{
   if(mode==="login"){await loginEmail(email,password);}
   else if(mode==="register"){
    const result=await registerEmail({name,email,phone,password,referral,agree});
    if(alive.current&&!result.signedIn){setMode("confirm");setMessage("If confirmation is required, check your inbox and spam folder. Activate the account on Kivora's website, then return here to sign in.")}
   }else if(mode==="reset"){
    await resetEmail(email);
    if(alive.current)setMessage("If an account exists for this email, follow the recovery instructions sent to your inbox. Return here after changing your password.");
   }
  }catch(e){if(alive.current)setError(e?.message||"Something went wrong. Try again.")}
  finally{running.current=false;if(alive.current){setBusy(false);setPassword("");setShow(false)}}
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
     <p className="auth-intro">{mode==="register"?"Join the same Kivora marketplace.":mode==="reset"?"Recover your email-based account.":"Sign in with your existing email and password."}</p>
     <form className="auth-form" onSubmit={submit}>
      {mode==="register"&&(
       <>
        <label>Full name<input required autoComplete="name" maxLength={80} value={name} onChange={e=>setName(e.target.value)} placeholder="Your full name"/></label>
        <label>Ghana phone number<input required type="tel" autoComplete="tel" maxLength={20} value={phone} onChange={e=>setPhone(e.target.value)} placeholder="024 123 4567"/></label>
       </>
      )}
      <label>Email address<input required type="email" autoComplete="email" maxLength={255} value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></label>
      {mode!=="reset"&&(
       <label>Password
        <span className="password-field">
         <input required type={show?"text":"password"} autoComplete={mode==="register"?"new-password":"current-password"} minLength={mode==="register"?8:1} maxLength={72} value={password} onChange={e=>setPassword(e.target.value)} placeholder={mode==="register"?"At least 8 characters":"Enter password"}/>
         <button type="button" aria-label={show?"Hide password":"Show password"} onClick={()=>setShow(v=>!v)}>{show?<EyeOff size={20}/>:<Eye size={20}/>}</button>
        </span>
       </label>
      )}
      {mode==="register"&&(
       <>
        <label>Referral code (optional)<input maxLength={16} autoComplete="off" value={referral} onChange={e=>setReferral(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,""))} placeholder="Enter referral code"/></label>
        <label className="auth-terms"><input type="checkbox" checked={agree} onChange={e=>setAgree(e.target.checked)}/><span>I accept Kivora's <a href="https://kivoragh.shop/terms" target="_blank" rel="noopener noreferrer">Terms</a> and <a href="https://kivoragh.shop/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</span></label>
       </>
      )}
      {mode==="login"&&<button type="button" className="text-button forgot" disabled={busy} onClick={()=>changeMode("reset")}>Forgot password?</button>}
      {error&&<p className="auth-error" role="alert">{error}</p>}
      {message&&<p className="auth-message" role="status">{message}</p>}
      <button className="primary auth-submit" type="submit" disabled={busy||(mode==="register"&&!agree)}>{busy&&<Loader label="Submitting"/>}{busy?"Please wait…":mode==="register"?"Create account":mode==="reset"?"Send recovery email":"Sign in"}</button>
     </form>
     <button type="button" className="text-button auth-switch" disabled={busy} onClick={()=>changeMode(mode==="login"?"register":"login")}>{mode==="login"?"New to Kivora? Create an account":"Back to sign in"}</button>
     <p className="auth-footnote">Phone-only and Google/Apple accounts: use the <a href="https://kivoragh.shop/login" target="_blank" rel="noopener noreferrer">Kivora website</a> for now. This internal build signs in with email only.</p>
    </>
   )}
  </section>
 );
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
    <p className="auth-email">{user.email}</p>
    {loading?<p className="auth-status"><Loader/> Checking profile…</p>:data?.profileError?<button className="text-button" onClick={()=>retry(n=>n+1)}><RefreshCw size={14}/> Retry profile</button>:<p className="auth-status"><ShieldCheck size={17}/>{data?.profile?.phone_verified_at?"Phone verified":"Phone verification still required before applicable account features"}</p>}
   </section>
   <section className="detail-panel auth-wallet">
    <h2><Wallet size={19}/> Store credit</h2>
    {loading?<div className="skeleton-line price-line shimmer" role="status" aria-label="Checking credit"/>:data?.balanceError?<button className="text-button" onClick={()=>retry(n=>n+1)}>Balance unavailable · Retry</button>:<strong>{Number.isFinite(data?.balance)?"GH₵ "+data.balance.toFixed(2):"Unavailable"}</strong>}
    <p>Promotional credit. Not withdrawable or transferable.</p>
   </section>
   <section className="detail-panel">
    {error&&<p className="auth-error" role="alert">{error}</p>}
    <button className="auth-logout" disabled={busy} onClick={signOut}>{busy?<Loader label="Signing out"/>:<LogOut size={18}/>} {busy?"Signing out…":"Sign out"}</button>
    <p className="auth-footnote">Sign-in lasts while this app process is open. Cart and wishlist are still stored on this device, not synced to your account.</p>
   </section>
  </>
 );
}
export default function AccountPanel({auth}){
 if(auth.loading)return <section className="auth-card auth-confirm"><Loader label="Checking sign-in"/><p>Checking your account…</p></section>;
 return auth.user?<SignedIn key={auth.user.id} user={auth.user}/>:<AuthForm/>;
}
