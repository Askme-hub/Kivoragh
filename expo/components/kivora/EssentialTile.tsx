import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/Text";

import { EssentialArt, type EssentialKind } from "./EssentialArt";

export interface EssentialTileProps {
  kind: EssentialKind;
  title: string;
  caption: string;
  /** The tile's own ground, as on the website. */
  color: string;
  onPress: () => void;
}

/** One of the coloured square shortcuts under the promotions. */
export function EssentialTile({ kind, title, caption, color, onPress }: EssentialTileProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${caption}`}
      onPress={onPress}
      className="rounded-[14px] p-[9px] active:opacity-80"
      style={{ width: 126, aspectRatio: 1, backgroundColor: color, justifyContent: "space-between" }}
    >
      <Text className="font-ui-bold text-[14px] leading-[18px] text-white">{title}</Text>
      <View className="items-center">
        <EssentialArt kind={kind} width={76} />
      </View>
      <View className="self-center rounded-full bg-white px-stack py-[3px]">
        <Text className="font-ui-bold text-[11px] leading-[14px] text-[#303030]">{caption}</Text>
      </View>
    </Pressable>
  );
}

