import { View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";

/** A short plain message in place of content: what could not be loaded and a way to try again, or what is not there yet. */
export function Notice({ message, action }: { message: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View className="mx-item items-center gap-item rounded-card bg-card p-inset">
      <Text className="text-center text-[15px] leading-[21px] text-muted-foreground">{message}</Text>
      {action ? (
        <Button variant="tinted" className="min-h-[44px] self-stretch" onPress={action.onPress}>
          {action.label}
        </Button>
      ) : null}
    </View>
  );
}
