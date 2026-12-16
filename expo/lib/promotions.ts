// Kivora's own permanent promotions, the same five as the website's home slideshow.
export interface Promotion {
  id: string;
  label: string;
  title: string;
  image: number;
  /** The slide's own art colors: ground, text on it and the label accent. */
  color: string;
  text: string;
  accent: string;
}

export const promotions: Promotion[] = [
  { id: "marketplace", label: "Kivora Ghana", title: "Everything you need, in one place.", image: require("../assets/promotions/marketplace.webp"), color: "#9c3505", text: "#ffffff", accent: "#ffdbaf" },
  { id: "tech", label: "Electronics & gadgets", title: "Upgrade your everyday.", image: require("../assets/promotions/tech.webp"), color: "#0c1c3e", text: "#ffffff", accent: "#b9d6ff" },
  { id: "fashion", label: "Fashion & lifestyle", title: "Find your next favourite look.", image: require("../assets/promotions/fashion.webp"), color: "#f6d7c8", text: "#4e211e", accent: "#8a3f33" },
  { id: "groceries", label: "Groceries", title: "Stock up on the everyday.", image: require("../assets/promotions/groceries.webp"), color: "#465020", text: "#ffffff", accent: "#fce5a6" },
  { id: "food", label: "Kivora Food", title: "Something delicious awaits.", image: require("../assets/promotions/food.webp"), color: "#7d251c", text: "#ffffff", accent: "#ffe2a7" },
];
