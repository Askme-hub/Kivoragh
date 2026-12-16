import { useId } from "react";
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from "react-native-svg";

export type EssentialKind = "shop" | "delivery" | "support" | "food";

/** The website's essentials illustrations (src/components/HomeEssentialIcon.tsx), drawn with react-native-svg. */
export function EssentialArt({ kind, width = 84 }: { kind: EssentialKind; width?: number }) {
  const id = useId().replace(/:/g, "");
  const light = id + "-light";
  const gold = id + "-gold";
  const ink = id + "-ink";
  return (
    <Svg width={width} height={(width * 82) / 112} viewBox="0 0 112 82" fill="none">
      <Defs>
        <LinearGradient id={light} x1="0" y1="0" x2="1" y2="1"><Stop stopColor="#FFFFFF"/><Stop offset="1" stopColor="#D9E2E9"/></LinearGradient>
        <LinearGradient id={gold} x1="0" y1="0" x2="1" y2="1"><Stop stopColor="#FFD181"/><Stop offset="1" stopColor="#EC8B28"/></LinearGradient>
        <LinearGradient id={ink} x1="0" y1="0" x2="1" y2="1"><Stop stopColor="#526574"/><Stop offset="1" stopColor="#243544"/></LinearGradient>
      </Defs>
      <Ellipse cx="56" cy="73" rx="43" ry="5" fill="#17212B" opacity=".17"/>
      {kind === "shop" && <>
        <Path d="M64 18 91 22 100 65 62 72 57 26Z" fill="#E3AF60"/>
        <Path d="m62 72 38-7-8-5-35 5z" fill="#BF8539"/>
        <Path d="M69 28V20a9 9 0 0 1 18 0v8" stroke="#724A25" strokeWidth="3.5" strokeLinecap="round"/>
        <Path d="M19 27 30 21 80 25 85 66 73 75 16 67Z" fill="#C6D0DA"/>
        <Path d="M19 27 73 30 73 75 16 67Z" fill={`url(#${light})`}/>
        <Path d="m73 30 7-5 5 41-12 9z" fill="#B5C0CA"/>
        <Path d="M32 35V23a11 11 0 0 1 22 0v13" stroke="#79542F" strokeWidth="4" strokeLinecap="round"/>
        <Path d="M36 45h18l-3 11H39l-5-17h-5" stroke="#F4811B" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"/>
        <Circle cx="41" cy="61" r="2.2" fill="#F4811B"/><Circle cx="51" cy="61" r="2.2" fill="#F4811B"/>
      </>}
      {kind === "delivery" && <>
        <Path d="m13 23 57-8 13 9-57 9z" fill="#F4F7FA"/>
        <Path d="M13 23 26 33v35L13 58Z" fill="#BBCBD2"/>
        <Path d="M26 33 83 24v35L26 69Z" fill={`url(#${light})`}/>
        <Path d="m36 45 12-2 5 6-12 2m7-8-3 12" stroke="#F18021" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
        <Path d="m65 38 23-4 12 16v13l-35 7Z" fill={`url(#${gold})`}/>
        <Path d="m76 39 10-2 9 13-19 3z" fill="#436475"/>
        <Path d="m78 41 6-1 5 8-11 2z" fill="#A4D8E8"/>
        <Path d="m65 57 35-7v13l-35 7Z" fill="#D98227"/>
        <Path d="M24 65 65 58v9l-41 7z" fill="#384954"/>
        <Circle cx="38" cy="69" r="9" fill="#263743"/><Circle cx="38" cy="69" r="4.5" fill="#B9C8D2"/>
        <Circle cx="87" cy="64" r="9" fill="#263743"/><Circle cx="87" cy="64" r="4.5" fill="#B9C8D2"/>
        <Path d="m96 55 4-1v5l-4 1z" fill="#FFF0BF"/>
        <Path d="M4 42h15M7 49h10M3 56h10" stroke="#FFFFFF" strokeOpacity=".65" strokeWidth="2.5" strokeLinecap="round"/>
      </>}
      {kind === "support" && <>
        <G transform="rotate(-13 54 42)">
          <Rect x="35" y="7" width="36" height="65" rx="8" fill="#172938"/>
          <Rect x="38" y="9" width="30" height="60" rx="6" fill={`url(#${light})`}/>
          <Rect x="41" y="16" width="24" height="44" rx="3" fill="#E8F4EE"/>
          <Path d="M49 39c2-2 3-1 5 1l3 3c1 1 1 3-1 4-5 2-12-6-13-10-1-3 1-5 2-5 2-1 4 3 4 4Z" fill="#198F5D"/>
          <Path d="M49 12h9" stroke="#667482" strokeWidth="2" strokeLinecap="round"/>
          <Circle cx="53" cy="65" r="2" fill="#A3B0B9"/>
        </G>
        <Path d="M17 44v-9a21 21 0 0 1 42 0v9" stroke="#283947" strokeWidth="6" strokeLinecap="round"/>
        <Path d="M17 35a21 21 0 0 1 42 0" stroke="#73838F" strokeWidth="2.2" strokeLinecap="round"/>
        <Rect x="12" y="35" width="11" height="20" rx="5" fill={`url(#${ink})`}/>
        <Rect x="53" y="35" width="11" height="20" rx="5" fill={`url(#${ink})`}/>
        <Path d="M59 54c0 10-10 12-17 12" stroke="#293947" strokeWidth="3" strokeLinecap="round"/><Rect x="36" y="63" width="11" height="6" rx="3" fill="#273A48"/>
        <Path d="M75 15h20a7 7 0 0 1 7 7v10a7 7 0 0 1-7 7H85l-7 6v-6h-3a7 7 0 0 1-7-7V22a7 7 0 0 1 7-7" fill="#FFFFFF"/>
        {[78,85,92].map(x=><Circle key={x} cx={x} cy="27" r="2" fill="#BF587B"/>)}
      </>}
      {kind === "food" && <>
        <Path d="M65 12 98 12 94 62H69Z" fill="#F8D89E"/>
        <Path d="M65 12h33l-1 6H66z" fill="#FFF2D7"/>
        <Path d="M83 12V3h10" stroke="#F6EFE4" strokeWidth="4" strokeLinecap="round"/>
        <Path d="M69 28h26l-2 20H71z" fill="#EA7E37"/>
        <Path d="M10 45c2-20 19-31 41-31 20 0 36 12 38 29Z" fill={`url(#${gold})`}/>
        <Path d="M12 45c0 4 8 5 15 3 7 6 15 0 22 3 8 4 14-4 20-1 7 2 12-2 18-5" stroke="#65A54A" strokeWidth="6" strokeLinecap="round"/>
        <Path d="M12 51c15 7 57 8 75 0" stroke="#A63F22" strokeWidth="7" strokeLinecap="round"/>
        <Path d="m13 51 30 4 13 7 15-9 15-2" fill="#FFD25F"/>
        <Path d="M14 58h72c-2 13-15 15-36 15S16 69 14 58Z" fill={`url(#${gold})`}/>
        <Path d="M24 28l4-2m12-3 4 1m12-1 4 2m12 4 3 2m-27 3 3-1" stroke="#FFF1CB" strokeWidth="2.4" strokeLinecap="round"/>
      </>}
    </Svg>
  );
}
