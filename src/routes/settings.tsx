import { useServerFn } from "@tanstack/react-start";
import { sendPhoneOTP, verifyPhoneOTP } from "@/lib/phone-otp.functions";
import { PushToggle } from "@/components/PushToggle";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Camera, ArrowLeft, ChevronRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useProfile, profileQueryKey } from "@/lib/profile";
import { useAuth } from "@/hooks/use-auth";
import { SavedAddresses } from "@/components/SavedAddresses";
import { InstallAppButton } from "@/components/InstallAppButton";
import { ThemeToggle } from "@/components/ThemeToggle";

export const Route = createFileRoute("/settings")({
  component: SettingsPage,
  head: () => ({
    meta: [
      { title: "Account Settings – Kivora Ghana" },
      { name: "description", content: "Update your Kivora profile, password, delivery addresses and app appearance." },
      { property: "og:title", content: "Account Settings – Kivora Ghana" },
      { property: "og:description", content: "Manage your Kivora account details, password and delivery addresses." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

const inputCls =
  "min-h-11 w-full min-w-0 rounded-lg border border-border bg-background px-3 py-3 text-base text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60";

function SettingsPage() {
  const { user, loading } = useAuth();

  if (loading) return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;

  if (!user) {
    return (
      <div>
        <div className="px-4 py-10 text-center">
          <p className="text-muted-foreground text-sm">Sign in to manage your account details.</p>
          <Link to="/login" className="inline-block mt-4 bg-primary text-primary-foreground font-bold px-6 py-3 rounded-lg">
            Log in / Sign up
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="pb-10">
      <div className="mx-auto hidden max-w-2xl items-center gap-3 px-3 pt-4 md:flex sm:px-6"><Link to="/account" aria-label="Back to account" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-border bg-card"><ArrowLeft size={20}/></Link><div className="min-w-0"><h1 className="font-display text-2xl font-bold">Account settings</h1><p className="text-xs text-muted-foreground">Manage your profile and preferences</p></div></div>
      <div key={user.id} className="mx-auto max-w-2xl space-y-3 px-3 py-3 sm:px-6">
        <nav aria-label="Settings sections" className="divide-y divide-border rounded-lg border border-border bg-card px-3">
          {[["profile","Profile"],["delivery-addresses","Delivery addresses"],["password","Password"],["notifications","Notifications"],["appearance","Appearance"]].map(([id,label])=><a key={id} href={"#"+id} className="flex min-h-12 items-center justify-between text-sm font-medium">{label}<ChevronRight size={16} className="text-muted-foreground"/></a>)}
        </nav>
        <ProfileCard userId={user.id} email={user.email ?? ""} />
        <SavedAddresses userId={user.id}/>
        <PasswordCard />
        <div id="notifications" className="scroll-mt-24"><PushToggle compact/></div>
        <AppearanceCard />
        <InstallAppButton/>
        <DangerCard />
      </div>
    </div>
  );
}

function Card({ title, subtitle, children, id }: { title: string; subtitle?: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="min-w-0 scroll-mt-24 rounded-lg border border-border bg-card p-3 sm:p-5">
      <h2 className="font-bold text-foreground">{title}</h2>
      {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

function ProfileCard({ userId, email }: { userId: string; email: string }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  const { data: profile, isLoading: profileLoading, isError: profileError } = useProfile(userId);

  useEffect(() => {
    if (profile?.display_name) setName(profile.display_name);
  }, [profile]);

  const avatarUrl = profile?.avatar_url ?? null;
  const initial = (profile?.display_name || email || "K").charAt(0).toUpperCase();

  const setAvatar = async (url: string | null) => {
    const { error } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", userId);
    if (error) throw error;
    await supabase.auth.updateUser({ data: { avatar_url: url } });
    await qc.invalidateQueries({ queryKey: profileQueryKey(userId) });
  };

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/jpeg","image/png","image/webp","image/avif"].includes(file.type)) return toast.error("Please choose a JPG, PNG, WebP or AVIF image");
    if (file.size > 5 * 1024 * 1024) return toast.error("Image must be smaller than 5MB");
    setUploading(true);
    try {
      const ext = file.type==="image/jpeg"?"jpg":file.type.split("/")[1];
      const path = `${userId}/avatars/${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("product-images")
        .upload(path, file, { upsert: true, contentType: file.type });
      if (upErr) throw upErr;
      const { data } = supabase.storage.from("product-images").getPublicUrl(path);
      await setAvatar(data.publicUrl);
      toast.success("Profile picture updated");
    } catch (err: any) {
      toast.error(err?.message ?? "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const removeAvatar = async () => {
    setUploading(true);
    try {
      await setAvatar(null);
      toast.success("Profile picture removed");
    } catch (err: any) {
      toast.error(err?.message ?? "Could not remove picture");
    } finally {
      setUploading(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) return toast.error("Name must be at least 2 characters");
    setBusy(true);
    const { error } = await supabase.from("profiles").update({ display_name: trimmed }).eq("id", userId);
    if (!error) await supabase.auth.updateUser({ data: { display_name: trimmed } });
    setBusy(false);
    if (error) return toast.error(error.message);
    await qc.invalidateQueries({ queryKey: profileQueryKey(userId) });
    toast.success("Profile updated");
  };

  return (
    <Card id="profile" title="Profile" subtitle="Your name and photo are shown on orders and messages.">
      <div className="flex min-w-0 items-center gap-3">
        <div className="relative shrink-0">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt="Your profile picture"
              className="w-20 h-20 rounded-full object-cover border-2 border-border"
            />
          ) : (
            <div className="w-20 h-20 rounded-full bg-primary/10 text-primary flex items-center justify-center text-2xl font-extrabold">
              {initial}
            </div>
          )}
        </div>
        <div className="flex-1 min-w-0 space-y-2">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold text-primary">
            {uploading ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
            {uploading ? "Uploading…" : avatarUrl ? "Change photo" : "Upload photo"}
            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" onChange={onPick} disabled={uploading} />
          </label>
          {avatarUrl && (
            <button
              type="button"
              onClick={removeAvatar}
              disabled={uploading}
              className="block min-h-11 text-xs text-muted-foreground hover:text-destructive"
            >
              Remove photo
            </button>
          )}
          <p className="text-[11px] text-muted-foreground">JPG, PNG, WebP or AVIF, up to 5MB.</p>
        </div>
      </div>

      <form onSubmit={save} className="space-y-3">
        <div>
          <label className="block text-xs font-semibold text-muted-foreground mb-1">Display name</label>
          <input aria-label="Display name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className={inputCls} />
        </div>
        <div>
          <label className="block text-xs font-semibold text-muted-foreground mb-1">Email</label>
          <input aria-label="Email" value={email} disabled className={inputCls} />
          <p className="text-[11px] text-muted-foreground mt-1">Contact support to change your email address.</p>
        </div>
        <button disabled={busy} className="w-full bg-primary text-primary-foreground font-bold py-3 rounded-lg disabled:opacity-60">
          {busy ? "Saving…" : "Save changes"}
        </button>
      </form>
      <PhoneVerification userId={userId} phone={profile?.phone??""} verifiedAt={profile?.phone_verified_at??null} unavailable={profileLoading||profileError||!profile}/>
    </Card>
  );
}

function PhoneVerification({userId,phone,verifiedAt,unavailable}:{userId:string;phone:string;verifiedAt:string|null;unavailable:boolean}) {
  const qc=useQueryClient();
  const send=useServerFn(sendPhoneOTP);
  const verify=useServerFn(verifyPhoneOTP);
  const [value,setValue]=useState(phone);
  const [challenge,setChallenge]=useState("");
  const [code,setCode]=useState("");
  const [busy,setBusy]=useState(false);
  const [retryAt,setRetryAt]=useState(0);
  const [now,setNow]=useState(Date.now());
  useEffect(()=>{setValue(phone);setChallenge("");setCode("");},[phone,userId]);
  useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t);},[]);
  const normalize=(raw:string)=>{
    let n=raw.replace(/[\s()-]/g,"");
    if(n.startsWith("+"))n=n.slice(1);
    if(n.startsWith("00233"))n=n.slice(2);
    if(/^0\d{9}$/.test(n))n="233"+n.slice(1);
    if(/^\d{9}$/.test(n))n="233"+n;
    return /^233\d{9}$/.test(n)?n:"";
  };
  const normalized=normalize(value);
  const verified=!!verifiedAt&&!!normalized&&normalized===normalize(phone);
  const fresh=verified&&now-new Date(verifiedAt!).getTime()<24*3600000;
  const seconds=Math.max(0,Math.ceil((retryAt-now)/1000));
  async function requestCode(){
    if(busy||!normalized||seconds>0||unavailable)return;
    setBusy(true);
    setChallenge("");setCode("");
    try{
      await send({data:{phone:normalized}});
      setChallenge(normalized);setRetryAt(Date.now()+60000);setNow(Date.now());
      toast.success("Verification code sent");
    }catch(e:any){toast.error(e?.message??"Unable to send code");}
    finally{setBusy(false);}
  }
  async function confirmCode(){
    if(busy||!challenge||challenge!==normalized||!/^\d{6}$/.test(code)||unavailable)return;
    setBusy(true);
    try{
      await verify({data:{phone:challenge,code}});
      await qc.invalidateQueries({queryKey:profileQueryKey(userId)});
      const {data,error}=await supabase.from("profiles").select("phone,phone_verified_at").eq("id",userId).single();
      if(error||normalize(data?.phone??"")!==challenge||!data?.phone_verified_at)throw Error("Verification could not be confirmed. Request another code.");
      setChallenge("");setCode("");toast.success("Phone number verified");
    }catch(e:any){toast.error(e?.message??"Verification failed");}
    finally{setBusy(false);}
  }
  return <section className="space-y-3 border-t border-border pt-4">
    <h3 className="font-bold">Phone number verification</h3>
    <p className="text-xs text-muted-foreground">Verify your Ghana phone number using an SMS code. Use the same number on your delivery address. Door Pay on Delivery requires verification within the last 24 hours.</p>
    <label htmlFor="profile-phone" className="block text-xs font-semibold">Phone number</label>
    <input id="profile-phone" type="tel" autoComplete="tel" maxLength={20} value={value} onChange={e=>{setValue(e.target.value);setChallenge("");setCode("");}} placeholder="024 123 4567" disabled={busy||unavailable} className={inputCls}/>
    <p role="status" className={verified?"text-sm font-semibold text-green-700":"text-sm text-muted-foreground"}>{unavailable?"Profile unavailable. Refresh to retry.":verified?(fresh?"Phone number verified":"Phone verified — renew for Pay on Delivery"):"Phone number not verified"}</p>
    {(!fresh||challenge)&&<button type="button" onClick={requestCode} disabled={busy||!normalized||seconds>0||unavailable} className="min-h-11 w-full rounded-lg bg-primary px-3 font-bold text-primary-foreground disabled:opacity-50">{busy?"Please wait…":seconds>0?`Resend in ${seconds}s`:challenge?"Resend code":verified?"Renew verification":"Send verification code"}</button>}
    {challenge&&<div className="space-y-2"><label htmlFor="profile-phone-code" className="text-sm font-semibold">Six-digit SMS code</label><input id="profile-phone-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,"").slice(0,6))} disabled={busy} className={inputCls} placeholder="000000"/><button type="button" onClick={confirmCode} disabled={busy||code.length!==6} className="min-h-11 w-full rounded-lg bg-primary font-bold text-primary-foreground disabled:opacity-50">Verify and save phone number</button></div>}
    <p className="text-xs text-muted-foreground">Your saved number changes only after successful verification.</p>
  </section>;
}

function PasswordCard() {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.length < 6) return toast.error("Password must be at least 6 characters");
    if (pw !== pw2) return toast.error("Passwords do not match");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return toast.error(error.message);
    setPw("");
    setPw2("");
    toast.success("Password updated");
  };

  return (
    <Card id="password" title="Password" subtitle="Choose a strong password you don't use elsewhere.">
      <form onSubmit={save} className="space-y-3">
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="New password" placeholder="New password" className={inputCls} autoComplete="new-password" />
        <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} aria-label="Confirm new password" placeholder="Confirm new password" className={inputCls} autoComplete="new-password" />
        <button disabled={busy} className="w-full bg-foreground text-background font-bold py-3 rounded-lg disabled:opacity-60">
          {busy ? "Updating…" : "Update password"}
        </button>
      </form>
    </Card>
  );
}

function AppearanceCard() {
  return (
    <Card id="appearance" title="Appearance" subtitle="Light, dark or match your device.">
      <ThemeToggle />
    </Card>
  );
}

function DangerCard() {
  const router = useRouter();
  const [busy,setBusy]=useState(false);
  const logout = async () => {
    if(busy)return;
    setBusy(true);
    try{const {error}=await supabase.auth.signOut();if(error)throw error;toast.success("Signed out");await router.navigate({to:"/login"});}catch{toast.error("Could not sign out. Try again.");}finally{setBusy(false);}
  };
  return (
    <Card title="Session">
      <button type="button" disabled={busy} onClick={logout} className="w-full border border-border text-destructive font-bold py-3 rounded-lg disabled:opacity-50">
        {busy?"Signing out…":"Log out"}
      </button>
    </Card>
  );
}
