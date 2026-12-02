import { PushToggle } from "@/components/PushToggle";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, MapPin, Trash2, Plus, Camera, ArrowLeft } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useProfile, profileQueryKey } from "@/lib/profile";
import { useAuth } from "@/hooks/use-auth";
import { useAddresses, useDeleteAddress } from "@/lib/addresses";
import { PageHeader } from "@/components/PageHeader";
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
  "min-h-12 w-full min-w-0 rounded-xl border border-border bg-background px-3 py-3 text-base text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60";

function SettingsPage() {
  const { user, loading } = useAuth();

  if (loading) return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;

  if (!user) {
    return (
      <div>
        <PageHeader title="Account Settings" />
        <div className="px-4 py-10 text-center">
          <p className="text-muted-foreground text-sm">Sign in to manage your account details.</p>
          <Link to="/login" className="inline-block mt-4 bg-primary text-primary-foreground font-bold px-6 py-3 rounded-xl">
            Log in / Sign up
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="pb-10">
      <div className="mx-auto flex max-w-2xl items-center gap-3 px-3 pt-4 sm:px-6"><Link to="/account" aria-label="Back to account" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-card"><ArrowLeft size={20}/></Link><div className="min-w-0"><h1 className="font-display text-2xl font-bold">Account settings</h1><p className="text-xs text-muted-foreground">Manage your profile and preferences</p></div></div>
      <div className="mx-auto max-w-2xl space-y-4 px-3 py-4 sm:px-6">
        <ProfileCard userId={user.id} email={user.email ?? ""} />
        <PushToggle />
        <PasswordCard />
        <AddressesCard />
        <AppearanceCard />
        <DangerCard />
      </div>
    </div>
  );
}

function Card({ title, subtitle, children, id }: { title: string; subtitle?: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="min-w-0 scroll-mt-36 rounded-2xl border border-border bg-card p-3 sm:p-5">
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

  const { data: profile } = useProfile(userId);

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
    if (!file.type.startsWith("image/")) return toast.error("Please choose an image file");
    if (file.size > 5 * 1024 * 1024) return toast.error("Image must be smaller than 5MB");
    setUploading(true);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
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
    <Card title="Profile" subtitle="Your name and photo are shown on orders and messages.">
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
            <input type="file" accept="image/*" className="sr-only" onChange={onPick} disabled={uploading} />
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
          <p className="text-[11px] text-muted-foreground">JPG or PNG, up to 5MB.</p>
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
        <button disabled={busy} className="w-full bg-primary text-primary-foreground font-bold py-3 rounded-xl disabled:opacity-60">
          {busy ? "Saving…" : "Save changes"}
        </button>
      </form>
    </Card>
  );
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
    <Card title="Password" subtitle="Choose a strong password you don't use elsewhere.">
      <form onSubmit={save} className="space-y-3">
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="New password" placeholder="New password" className={inputCls} autoComplete="new-password" />
        <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} aria-label="Confirm new password" placeholder="Confirm new password" className={inputCls} autoComplete="new-password" />
        <button disabled={busy} className="w-full bg-foreground text-background font-bold py-3 rounded-xl disabled:opacity-60">
          {busy ? "Updating…" : "Update password"}
        </button>
      </form>
    </Card>
  );
}

function AddressesCard() {
  const { data: addresses, isLoading } = useAddresses();
  const del = useDeleteAddress();

  return (
    <Card id="delivery-addresses" title="Delivery addresses" subtitle="Saved addresses appear at checkout.">
      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 size={16} className="animate-spin" /> Loading…
        </div>
      ) : !addresses?.length ? (
        <p className="text-sm text-muted-foreground">No saved addresses yet.</p>
      ) : (
        <ul className="space-y-2">
          {addresses.map((a) => (
            <li key={a.id} className="flex items-start gap-3 border border-border rounded-xl p-3">
              <MapPin size={18} className="text-primary mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="break-words text-sm font-semibold">
                  {a.full_name} {a.is_default && <span className="text-[10px] uppercase text-primary font-bold">• Default</span>}
                </p>
                <p className="break-words text-xs text-muted-foreground">{a.address}, {a.city}, {a.region}</p>
                <p className="text-xs text-muted-foreground">{a.phone}</p>
              </div>
              <button
                aria-label="Delete address"
                onClick={() => { if (confirm("Delete this saved address?")) del.mutate(a.id, { onSuccess: () => toast.success("Address removed") }); }}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-destructive hover:bg-destructive/10"
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Link to="/checkout" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-primary">
        <Plus size={16} /> Add an address at checkout
      </Link>
    </Card>
  );
}

function AppearanceCard() {
  return (
    <Card title="Appearance" subtitle="Light, dark or match your device.">
      <ThemeToggle />
    </Card>
  );
}

function DangerCard() {
  const router = useRouter();
  const logout = async () => {
    await supabase.auth.signOut();
    toast.success("Signed out");
    router.navigate({ to: "/login" });
  };
  return (
    <Card title="Session">
      <button onClick={logout} className="w-full border-2 border-border text-primary font-bold py-3 rounded-xl">
        Log out
      </button>
    </Card>
  );
}
