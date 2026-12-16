import Constants from "expo-constants";
import { View } from "react-native";

import { LinkRow } from "@/components/kivora/LinkRow";
import { TabScreen } from "@/components/kivora/TabScreen";
import { Text } from "@/components/ui/Text";
import { SUPPORT_EMAIL, SUPPORT_PHONE, SUPPORT_WHATSAPP, telHref, whatsappHref } from "@/lib/config";
import { openExternal, openSite } from "@/lib/links";

export default function AccountScreen() {
  const version = Constants.expoConfig?.version;
  return (
    <TabScreen title="Account">
      <Text className="px-inset pb-stack pt-item font-ui-medium text-[13px] leading-[18px] text-muted-foreground">Help and contact</Text>
      <View className="mx-inset overflow-hidden rounded-card bg-card">
        <LinkRow symbol={{ ios: "message", android: "chat" }} label="Chat on WhatsApp" detail={SUPPORT_WHATSAPP} onPress={() => openExternal(whatsappHref(SUPPORT_WHATSAPP))} />
        <LinkRow separated symbol={{ ios: "phone", android: "call" }} label="Call Kivora" detail={SUPPORT_PHONE} onPress={() => openExternal(telHref(SUPPORT_PHONE))} />
        <LinkRow separated symbol={{ ios: "envelope", android: "mail" }} label="Email support" detail={SUPPORT_EMAIL} onPress={() => openExternal(`mailto:${SUPPORT_EMAIL}`)} />
        <LinkRow separated symbol={{ ios: "globe", android: "language" }} label="Open kivoragh.shop" onPress={() => openSite("/")} />
      </View>
      {version ? <Text className="mt-group text-center text-[13px] leading-[18px] text-muted-foreground">Kivora {version}</Text> : null}
    </TabScreen>
  );
}
