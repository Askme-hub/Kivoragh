import { describe, expect, it } from "vitest";
import { matchingSections, sectionIdsByTerm, SECTION_MATCH_CAP, type SearchSection } from "./subcategory-search";

const s = (id: string, name: string, group_name: string, category_name = "Fashion"): SearchSection => ({ id, name, group_name, category_name, image_url: null });
const sections = [s("a", "Sandals & Slippers", "Men's Fashion"), s("b", "Hoodies & Sweatshirts", "Men's Fashion"), s("c", "Sandals", "Women's Fashion"), s("d", "Rice & Grains", "Food Cupboard", "Groceries")];

describe("search reaches subcategories", () => {
  it("finds the sections a search word names, by section name or group", () => {
    expect(sectionIdsByTerm(["sandal"], sections)).toEqual([["a", "c"]]);
    expect(sectionIdsByTerm(["men", "hoodies"], sections)).toEqual([["a", "b", "c"], ["b"]]);
    expect(sectionIdsByTerm(["laptop"], sections)).toEqual([[]]);
  });
  it("ignores a word that names too many sections", () => {
    const many = Array.from({ length: SECTION_MATCH_CAP + 1 }, (_, i) => s("x" + i, "Shoes " + i, "Group"));
    expect(sectionIdsByTerm(["shoes"], many)).toEqual([[]]);
  });
  it("offers only sections that contain every word, name matches first", () => {
    expect(matchingSections(["sandals"], sections).map((x) => x.id)).toEqual(["c", "a"]);
    expect(matchingSections(["women", "sandals"], sections).map((x) => x.id)).toEqual(["c"]);
    expect(matchingSections(["rice"], sections).map((x) => x.id)).toEqual(["d"]);
    expect(matchingSections(["phone"], sections)).toEqual([]);
    expect(matchingSections(["s"], sections)).toEqual([]);
  });
});
