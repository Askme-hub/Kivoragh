import type { AndroidSymbol, SFSymbol } from "expo-symbols";

export interface AppTab {
  /** Route file under app/(tabs)/. */
  name: string;
  title: string;
  sf: { default: SFSymbol; selected: SFSymbol };
  md: AndroidSymbol;
  web: AndroidSymbol;
}

// The one list both tab layouts map over, in the same order as the website's phone menu.
export const tabs: AppTab[] = [
  { name: "index", title: "Home", sf: { default: "house", selected: "house.fill" }, md: "home", web: "home" },
  { name: "categories", title: "Categories", sf: { default: "square.grid.2x2", selected: "square.grid.2x2.fill" }, md: "grid_view", web: "grid_view" },
  { name: "cart", title: "Cart", sf: { default: "cart", selected: "cart.fill" }, md: "shopping_cart", web: "shopping_cart" },
  { name: "wishlist", title: "Wishlist", sf: { default: "heart", selected: "heart.fill" }, md: "favorite", web: "favorite" },
  { name: "account", title: "Account", sf: { default: "person", selected: "person.fill" }, md: "person", web: "person" },
];
