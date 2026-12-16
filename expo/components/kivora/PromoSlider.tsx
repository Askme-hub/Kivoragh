import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { Text } from "@/components/ui/Text";
import { READABLE_WIDTH } from "@/lib/layout";
import { promotions, type Promotion } from "@/lib/promotions";
import { radius, space } from "@/lib/theme";

const GAP = space.item;
// How much of the next slide stays in view, as on the website's phone layout.
const PEEK = 22;

function PromoCard({ promotion, width }: { promotion: Promotion; width: number }) {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${promotion.label}. ${promotion.title}`}
      style={{ width, aspectRatio: 2, borderRadius: radius.hero, backgroundColor: promotion.color, overflow: "hidden", flexDirection: "row" }}
    >
      <View style={{ width: "55%", justifyContent: "center", gap: 6, paddingVertical: 10, paddingHorizontal: space.item }}>
        <Text className="font-ui-bold text-[11px] uppercase leading-[13px]" style={{ color: promotion.accent, letterSpacing: 0.5 }}>
          {promotion.label}
        </Text>
        <Text className="font-ui-bold text-[22px] leading-[26px] tracking-tight" style={{ color: promotion.text }}>
          {promotion.title}
        </Text>
      </View>
      <View style={{ width: "45%" }}>
        <Image source={promotion.image} contentFit="cover" transition={200} style={{ width: "100%", height: "100%" }} />
        <LinearGradient
          colors={[promotion.color, `${promotion.color}00`]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: "14%" }}
        />
      </View>
    </View>
  );
}

/** Kivora's promotions: 2:1 cards that snap one at a time, the next one peeking in from the right. */
export function PromoSlider() {
  const { width: windowWidth } = useWindowDimensions();
  const [active, setActive] = useState(0);
  const cardWidth = Math.min(windowWidth, READABLE_WIDTH) - GAP - PEEK;
  const step = cardWidth + GAP;
  return (
    <View className="gap-item">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={step}
        scrollEventThrottle={16}
        onScroll={(event) => {
          const index = Math.round(event.nativeEvent.contentOffset.x / step);
          const next = Math.max(0, Math.min(promotions.length - 1, index));
          if (next !== active) setActive(next);
        }}
        contentContainerStyle={{ paddingHorizontal: GAP, gap: GAP }}
      >
        {promotions.map((promotion) => (
          <PromoCard key={promotion.id} promotion={promotion} width={cardWidth} />
        ))}
      </ScrollView>
      <View accessibilityLabel={`Promotion ${active + 1} of ${promotions.length}`} className="flex-row items-center justify-center gap-stack">
        {promotions.map((promotion, index) =>
          index === active ? (
            <View key={promotion.id} className="h-[7px] w-[23px] rounded-full bg-primary" />
          ) : (
            <View key={promotion.id} className="h-[8px] w-[8px] rounded-full border-[1.5px] border-foreground/60" />
          ),
        )}
      </View>
    </View>
  );
}

