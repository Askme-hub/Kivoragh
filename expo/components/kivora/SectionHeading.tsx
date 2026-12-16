import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/Text";

/** A section's name, with the way to all of it on the right when there is more. */
export function SectionHeading({ title, subtitle, onSeeAll }: { title: string; subtitle?: string; onSeeAll?: () => void }) {
  return (
    <View className="flex-row items-end gap-item px-item">
      <View className="flex-1">
        <Text accessibilityRole="header" className="font-ui-bold text-[21px] leading-[26px]">
          {title}
        </Text>
        {subtitle ? <Text className="text-[13px] leading-[18px] text-muted-foreground">{subtitle}</Text> : null}
      </View>
      {onSeeAll ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`See all ${title}`} onPress={onSeeAll} hitSlop={8} className="min-h-[44px] min-w-[44px] items-end justify-center active:opacity-60">
          <Text className="font-ui-bold text-[15px] leading-[20px] text-primary">See all</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
