import { describe, expect, it } from "vitest";
import {cleanSearch,searchTerms} from "./search-terms";
describe("catalogue search input",()=>{
  it("normalizes repeated whitespace",()=>expect(cleanSearch("  Samsung   phone  ")).toBe("Samsung phone"));
  it("deduplicates normalized terms",()=>expect(searchTerms("Rice rice RICE 5kg")).toEqual(["rice","5kg"]));
  it("removes filter syntax and preserves words",()=>expect(searchTerms("phone,(%_*)")).toEqual(["phone"]));
  it("handles accented names",()=>expect(searchTerms("Café")).toEqual(["café"]));
  it("bounds input length and number of terms",()=>{
    expect(cleanSearch("a".repeat(200))).toHaveLength(120);
    expect(searchTerms(Array.from({length:20},(_,i)=>"a"+i).join(" "))).toHaveLength(12);
  });
  it("does not create terms from punctuation-only input",()=>expect(searchTerms(",,,**()")).toEqual([]));
});
