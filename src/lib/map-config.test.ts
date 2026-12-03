import {describe,it,expect} from "vitest";
import {resolveMapConfig} from "./map-config";
describe("production map configuration",()=>{
  it("does not enable a production map without configuration",()=>expect(resolveMapConfig({})).toBeNull());
  it("enables Geoapify with linked required credits but keeps private maps off",()=>{
    const c=resolveMapConfig({geoapifyKey:"test-browser-key"});
    expect(c?.url).toContain("maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png");
    expect(c?.attribution).toContain("Powered by");
    expect(c?.attribution).toContain("OpenMapTiles");
    expect(c?.attribution).toContain("OpenStreetMap");
    expect(c?.privateAllowed).toBe(false);
  });
  it("requires explicit private map opt-in",()=>expect(resolveMapConfig({geoapifyKey:"test",allowPrivate:"true"})?.privateAllowed).toBe(true));
  it("never enables private maps with the public OSM test fallback",()=>expect(resolveMapConfig({allowOsmTest:"true",allowPrivate:"true"})?.privateAllowed).toBe(false));
  it("rejects insecure or incomplete custom tile URLs",()=>{
    expect(resolveMapConfig({tileUrl:"http://example.org/{z}/{x}/{y}.png",attribution:"Example"})).toBeNull();
    expect(resolveMapConfig({tileUrl:"https://example.org/{z}/{x}.png",attribution:"Example"})).toBeNull();
  });
  it("does not accept the documentation placeholder as a key",()=>expect(resolveMapConfig({geoapifyKey:"YOUR_API_KEY"})).toBeNull());
  it("escapes custom attribution",()=>expect(resolveMapConfig({tileUrl:"https://example.org/{z}/{x}/{y}.png",attribution:"<script>bad</script>"})?.attribution).toContain("&lt;script&gt;"));
  it("rejects public OSM in production without test opt-in",()=>expect(resolveMapConfig({tileUrl:"https://tile.openstreetmap.org/{z}/{x}/{y}.png",attribution:"OSM",allowPrivate:"true"})).toBeNull());
});
