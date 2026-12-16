import { Image, type ImageContentFit } from "expo-image";
import { useState } from "react";
import { View } from "react-native";

import { Text } from "@/components/ui/Text";

/** A photo from Kivora's storage that fills its parent; a missing or broken one says so instead of leaving a hole. */
export function RemotePhoto({ uri, label, fit = "contain" }: { uri: string | null | undefined; label?: string; fit?: ImageContentFit }) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  if (!uri || failedUri === uri) {
    return (
      <View className="flex-1 items-center justify-center p-stack">
        <Text className="text-center text-[11px] leading-[14px] text-muted-foreground">Photo unavailable</Text>
      </View>
    );
  }
  return (
    <Image
      source={{ uri }}
      accessibilityLabel={label}
      accessible={!!label}
      contentFit={fit}
      transition={200}
      recyclingKey={uri}
      onError={() => setFailedUri(uri)}
      style={{ width: "100%", height: "100%" }}
    />
  );
}
