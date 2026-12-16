import { describe, expect, test } from "bun:test";
import { categoryLayout,railCardWidth,STOREFRONT_MAX } from "./storefront-layout";
describe("Kivora storefront responsive sizes",()=>{
  for(const width of [320,360,390,430,640,900]){
    test(`category and rail tiles fit ${width}pt`,()=>{
      const size=Math.min(width,STOREFRONT_MAX),layout=categoryLayout(width);
      expect(layout.sidebar+32+layout.tileWidth*layout.columns+8*(layout.columns-1)).toBeLessThanOrEqual(size);
      expect(railCardWidth(width)*2+8+48).toBeLessThanOrEqual(size);
      expect(layout.columns).toBeGreaterThanOrEqual(2);
    });
  }
});
