import { describe, expect, test } from "bun:test";

import { listingQuery } from "./queries";
import { matchingSections, sectionIdsByTerm, SECTION_MATCH_CAP, type SearchSection } from "./sections";

const s = (id: string, name: string, group_name: string, category_name = "Fashion"): SearchSection => ({ id, name, group_name, category_name, image_url: null });
const sections = [s("a", "Sandals & Slippers", "Men's Fashion"), s("b", "Hoodies & Sweatshirts", "Men's Fashion"), s("c", "Sandals", "Women's Fashion"), s("d", "Rice & Grains", "Food Cupboard", "Groceries")];

describe("search reaches subcategories", () => {
  test("finds the sections a search word names, by section name or group", () => {
    expect(sectionIdsByTerm(["sandal"], sections)).toEqual([["a", "c"]]);
    expect(sectionIdsByTerm(["men", "hoodies"], sections)).toEqual([["a", "b", "c"], ["b"]]);
    expect(sectionIdsByTerm(["laptop"], sections)).toEqual([[]]);
  });
  test("ignores a word that names too many sections", () => {
    const many = Array.from({ length: SECTION_MATCH_CAP + 1 }, (_, i) => s("x" + i, "Shoes " + i, "Group"));
    expect(sectionIdsByTerm(["shoes"], many)).toEqual([[]]);
  });
  test("offers only sections that contain every word, name matches first", () => {
    expect(matchingSections(["sandals"], sections).map((x) => x.id)).toEqual(["c", "a"]);
    expect(matchingSections(["women", "sandals"], sections).map((x) => x.id)).toEqual(["c"]);
    expect(matchingSections(["phone"], sections)).toEqual([]);
    expect(matchingSections(["s"], sections)).toEqual([]);
  });
  test("a product matches a word through its subcategory as well as its own text", () => {
    const query = decodeURIComponent(listingQuery({ search: "sandal", sectionIds: [["a", "c"]] }, 0));
    expect(query).toContain("or=(name.ilike.*sandal*,category.ilike.*sandal*,description.ilike.*sandal*,subcategory_id.in.(a,c))");
    expect(decodeURIComponent(listingQuery({ search: "sandal" }, 0))).toContain("or=(name.ilike.*sandal*,category.ilike.*sandal*,description.ilike.*sandal*)");
  });
});
