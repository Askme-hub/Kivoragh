import { Linking } from "react-native";
import * as WebBrowser from "expo-web-browser";

import { SITE_URL } from "./config";

/** Opens a page of the Kivora website in the phone's in-app browser. */
export function openSite(path = "/") {
  void WebBrowser.openBrowserAsync(`${SITE_URL}${path}`);
}

/** Hands a tel:, mailto: or WhatsApp link to the phone. */
export function openExternal(url: string) {
  void Linking.openURL(url);
}
