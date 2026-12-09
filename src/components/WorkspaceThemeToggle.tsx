import {Sun,Moon,Monitor} from "lucide-react";
import {useTheme,type ThemeMode} from "@/lib/theme";
export function WorkspaceThemeToggle(){
 const {theme,setTheme}=useTheme();
 const options=[{value:"light",label:"White mode",icon:Sun},{value:"dark",label:"Dark mode",icon:Moon},{value:"system",label:"System mode",icon:Monitor}] as const;
 const Icon=options.find(o=>o.value===theme)?.icon??Monitor;
 return <label className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-foreground focus-within:ring-2 focus-within:ring-primary sm:w-auto sm:gap-2 sm:px-3"><Icon size={19}/><span className="hidden text-xs font-semibold sm:block">{options.find(o=>o.value===theme)?.label}</span><select aria-label="Appearance theme" value={theme} onChange={e=>setTheme(e.target.value as ThemeMode)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
}
