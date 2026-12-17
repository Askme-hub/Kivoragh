import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {moolreStatus} from "./moolre.server";

const reference="KV-0123456789ab-1700000000000";
beforeEach(()=>{
  vi.stubEnv("MOOLRE_API_USER","test-user");
  vi.stubEnv("MOOLRE_PUBKEY","test-key");
  vi.stubEnv("MOOLRE_ACCOUNT_NUMBER","test-account");
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe("ordinary provider status verification",()=>{
  it("uses a bounded status-only request, with the original reference",async()=>{
    const fetchMock=vi.fn(async (_url: string, init: RequestInit)=> {
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(init.signal?.aborted).toBe(false);
      return new Response(JSON.stringify({data:{txstatus:2,amount:"20",externalref:reference}}));
    });
    vi.stubGlobal("fetch",fetchMock);
    expect(await moolreStatus(reference)).toMatchObject({txstatus:2,amount:20,externalref:reference});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url,init]=fetchMock.mock.calls[0];
    expect(url).toBe("https://api.moolre.com/open/transact/status");
    expect(JSON.parse(String(init.body))).toMatchObject({id:reference,type:1,idtype:1});
  });
  it("does not convert a transport timeout into a definitive failed payment",async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>{throw new DOMException("Timed out","TimeoutError");}));
    await expect(moolreStatus(reference)).rejects.toThrow("Timed out");
  });
});
