import { Image } from "expo-image";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View, type TextInputProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GoogleButton } from "@/components/kivora/GoogleButton";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { lovable, NativeSignInError } from "@/integrations/lovable";
import { authClient } from "@/lib/auth/client";
import { loginError, normalizePhone, registrationError, signInEmail, validateRegistration, type Registration } from "@/lib/auth/identity";
import { requestPhoneSession } from "@/lib/auth/phone-login";
import { useAuth } from "@/lib/auth/provider";
import { SITE_URL } from "@/lib/config";
import { useScreenHeader } from "@/lib/header";
import { readable } from "@/lib/layout";
import { openSite } from "@/lib/links";
import { symbolProps } from "@/lib/symbols";
import { space, useThemeColors } from "@/lib/theme";

function Field({ label, ...props }: TextInputProps & { label: string }) {
  const colors = useThemeColors();
  return <View className="gap-inline">
    <Text className="font-ui-medium text-[13px] leading-[18px]">{label}</Text>
    <TextInput accessibilityLabel={label} placeholderTextColor={colors.mutedForeground} selectionColor={colors.primary}
      className="min-h-[52px] rounded-control border border-border bg-card px-item py-stack font-ui text-[16px] text-foreground" {...props} />
  </View>;
}
function Password({ value, onChange, signup, disabled }: { value: string; onChange: (v: string) => void; signup: boolean; disabled: boolean }) {
  const [show, setShow] = useState(false);
  const colors = useThemeColors();
  return <View className="gap-inline">
    <Text className="font-ui-medium text-[13px] leading-[18px]">Password</Text>
    <View className="flex-row items-center overflow-hidden rounded-control border border-border bg-card">
      <TextInput accessibilityLabel="Password" className="min-h-[52px] flex-1 px-item py-stack font-ui text-[16px] text-foreground"
        value={value} onChangeText={onChange} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false}
        autoComplete={signup ? "new-password" : "current-password"} editable={!disabled} maxLength={72}
        placeholder={signup ? "At least 8 characters" : "Enter your password"} placeholderTextColor={colors.mutedForeground} selectionColor={colors.primary} />
      <Pressable accessibilityRole="button" accessibilityLabel={show ? "Hide password" : "Show password"} onPress={() => setShow((v) => !v)}
        className="h-[48px] w-[48px] items-center justify-center">
        <SymbolView {...symbolProps(show ? "eye.slash" : "eye")} size={23} tintColor={colors.mutedForeground} />
      </Pressable>
    </View>
  </View>;
}
function TextLink({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable disabled={disabled} accessibilityRole="button" onPress={onPress} className="min-h-[44px] justify-center active:opacity-60">
    <Text className="text-center font-ui-medium text-[14px] leading-[20px] text-primary">{label}</Text>
  </Pressable>;
}
function accountRoute() {
  if (router.canGoBack()) router.back();
  else router.replace("/account");
}
export default function SignInScreen() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<"login" | "signup">(params.mode === "signup" ? "signup" : "login");
  const signup = mode === "signup";
  const header = useScreenHeader(signup ? "Create account" : "Sign in");
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const auth = useAuth();
  const toast = useToast();
  const [identifier, setIdentifier] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [referral, setReferral] = useState("");
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState("");
  const submitting = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const switchMode = (next: "login" | "signup") => { setMode(next); setMessage(""); setPassword(""); setAgreed(false); setSent(""); };

  const submit = async () => {
    if (submitting.current || auth.status === "loading" || auth.status === "signed-in") return;
    setMessage("");
    let registration: ReturnType<typeof validateRegistration> | undefined;
    let email: string | null = null;
    if (signup) {
      try {
        const input: Registration = { name, email: identifier, phone, password, referral, agreed };
        registration = validateRegistration(input);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Check your account details.");
        return;
      }
    } else {
      email = signInEmail(identifier);
      if (!email || !password) { setMessage("Enter a valid email or Ghana phone number and your password."); return; }
    }
    submitting.current = true;
    setBusy(true);
    try {
      if (registration) {
        const { data, error } = await authClient.signUp({
          email: registration.email, password,
          options: {
            emailRedirectTo: SITE_URL,
            data: { display_name: registration.name, phone: registration.phone, terms_accepted_at: new Date().toISOString(), referral_code: registration.referral },
          },
        });
        if (error) throw error;
        if (!mounted.current) return;
        setPassword("");
        if (!data.session) { setSent(registration.email); return; }
        toast.show({ message: "Welcome to Kivora", symbol: "checkmark.circle" });
      } else {
        // A phone number goes to Kivora's sign-in service, which finds the account that owns it as the website does.
        const phoneNumber = identifier.includes("@") ? null : normalizePhone(identifier);
        const viaPhone = phoneNumber ? await requestPhoneSession(phoneNumber, password) : null;
        if (viaPhone?.kind === "refused") throw { status: viaPhone.status };
        const { error } = viaPhone?.kind === "session"
          ? await authClient.setSession({ access_token: viaPhone.access_token, refresh_token: viaPhone.refresh_token })
          // Service out of reach: phone-only accounts can still sign in directly.
          : await authClient.signInWithPassword({ email: email!, password });
        if (error) throw error;
        if (!mounted.current) return;
        setPassword("");
        toast.show({ message: "Signed in to Kivora", symbol: "checkmark.circle" });
      }
      accountRoute();
    } catch (error) {
      if (mounted.current) setMessage(signup ? registrationError(error) : loginError(error));
    } finally { submitting.current = false; if (mounted.current) setBusy(false); }
  };

  const google = async () => {
    if (submitting.current || auth.status === "loading" || auth.status === "signed-in") return;
    submitting.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await lovable.auth.signInWithOAuth("google");
      if (!mounted.current || result.redirected) return;
      if (result.error) {
        // Closing the browser is a choice, not a failure.
        if (!(result.error instanceof NativeSignInError && result.error.code === "cancelled")) setMessage("Google sign-in did not complete. Please try again.");
        return;
      }
      toast.show({ message: "Signed in to Kivora", symbol: "checkmark.circle" });
      accountRoute();
    } catch {
      if (mounted.current) setMessage("Google sign-in did not complete. Please try again.");
    } finally { submitting.current = false; if (mounted.current) setBusy(false); }
  };

  return <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} className="flex-1 bg-background">
    <Stack.Screen options={header} />
    <ScrollView keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[readable, { flexGrow: 1, paddingHorizontal: space.margin, paddingTop: space.inset, paddingBottom: insets.bottom + space.group }]}>
      <View className="items-center gap-stack pb-inset">
        <View className="h-[78px] w-[78px] items-center justify-center rounded-hero bg-primary-soft">
          <Image source={require("../assets/brand/mark.png")} accessibilityLabel="Kivora" contentFit="contain" style={{ width: 62, height: 62 }} />
        </View>
        <Text accessibilityRole="header" className="text-center font-ui-bold text-[26px] leading-[32px]">{sent ? "Check your email" : auth.status === "signed-in" ? "You're signed in" : signup ? "Join Kivora" : "Welcome back"}</Text>
        <Text className="text-center text-[15px] leading-[21px] text-muted-foreground">{sent ? `If confirmation is required, open the link sent to ${sent}, then return here to sign in.` : auth.status === "signed-in" ? "Your Kivora account is ready to use." : signup ? "Create an account to shop with Kivora." : "Sign in with your existing Kivora account."}</Text>
      </View>
      {sent ? <Button onPress={() => { setIdentifier(sent); switchMode("login"); }}>Back to sign in</Button> : auth.status === "signed-in" ?
        <Button onPress={accountRoute}>Continue to account</Button> :
        <View className="gap-item rounded-hero border-hairline border-border bg-card p-inset">
          {signup ? <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" maxLength={80} placeholder="Enter your full name" editable={!busy} /> : null}
          <Field label={signup ? "Email address" : "Phone number or email"} value={identifier} onChangeText={setIdentifier} maxLength={255} autoCapitalize="none" autoCorrect={false}
            autoComplete={signup ? "email" : "username"} keyboardType={signup ? "email-address" : "default"} placeholder={signup ? "you@example.com" : "024 123 4567 or email"} editable={!busy} />
          {signup ? <Field label="Ghana phone number" value={phone} onChangeText={setPhone} autoComplete="tel" keyboardType="phone-pad" maxLength={20} placeholder="024 123 4567" editable={!busy} /> : null}
          <Password value={password} onChange={setPassword} signup={signup} disabled={busy} />
          {signup ? <>
            <Field label="Referral code (optional)" value={referral} onChangeText={(v) => setReferral(v.toUpperCase().replace(/[^A-Z0-9]/g, ""))} maxLength={16} autoCapitalize="characters" editable={!busy} />
            <Pressable accessibilityRole="checkbox" accessibilityLabel="Accept terms and privacy policy" accessibilityState={{ checked: agreed }} disabled={busy} onPress={() => setAgreed((v) => !v)}
              className="min-h-[44px] flex-row items-center gap-stack">
              <View className={`h-[24px] w-[24px] items-center justify-center rounded-[6px] border ${agreed ? "border-primary bg-primary" : "border-border bg-background"}`}>
                {agreed ? <SymbolView {...symbolProps("checkmark")} size={17} tintColor={colors.primaryForeground} /> : null}
              </View>
              <Text className="flex-1 text-[14px] leading-[20px]">I accept Kivora's Terms and Privacy Policy.</Text>
            </Pressable>
            <View className="flex-row justify-around gap-stack">
              <TextLink label="Terms & conditions" onPress={() => openSite("/terms")} />
              <TextLink label="Privacy policy" onPress={() => openSite("/privacy")} />
            </View>
          </> : <Pressable accessibilityRole="button" disabled={busy} onPress={() => openSite("/forgot-password")} className="min-h-[44px] self-end justify-center">
            <Text className="font-ui-medium text-[14px] text-primary">Forgot password?</Text>
          </Pressable>}
          {message ? <Text accessibilityLiveRegion="polite" className="rounded-control bg-muted p-item text-[13px] leading-[19px] text-destructive">{message}</Text> : null}
          {auth.status === "unavailable" ? <Text className="text-[13px] text-muted-foreground">Your previous session could not be confirmed. Check your connection or sign in again.</Text> : null}
          <Button disabled={busy || auth.status === "loading" || (signup && !agreed)}
            className={`min-h-[52px] ${busy || auth.status === "loading" || (signup && !agreed) ? "opacity-60" : ""}`} onPress={() => void submit()}>
            {busy ? signup ? "Creating account…" : "Signing in…" : signup ? "Create account" : "Sign in"}
          </Button>
          {!signup ? <Text className="text-[12px] leading-[18px] text-muted-foreground">Use the phone number or email on your Kivora account.</Text> : null}
          <TextLink disabled={busy} label={signup ? "Already registered? Sign in" : "New to Kivora? Create an account"} onPress={() => switchMode(signup ? "login" : "signup")} />
        </View>}
      {!sent && auth.status !== "signed-in" ? <View className="mt-item gap-item">
        <View className="flex-row items-center gap-stack">
          <View className="h-px flex-1 bg-border" />
          <Text className="text-[13px] leading-[18px] text-muted-foreground">or</Text>
          <View className="h-px flex-1 bg-border" />
        </View>
        <GoogleButton disabled={busy || auth.status === "loading"} onPress={() => void google()} />
      </View> : null}
      {!sent && auth.status !== "signed-in" ? <View className="mt-item gap-inline">
        <TextLink disabled={busy} label={signup ? "Register with only a phone number on Kivora's website" : "Other sign-in methods on Kivora's website"} onPress={() => openSite("/login")} />
        <Text className="text-center text-[12px] leading-[18px] text-muted-foreground">Website sign-ins are separate from this app. You can return here to use your email or phone-only account.</Text>
        <TextLink disabled={busy} label="Continue browsing" onPress={accountRoute} />
      </View> : null}
    </ScrollView>
  </KeyboardAvoidingView>;
}
