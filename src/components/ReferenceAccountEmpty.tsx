import { Link } from "@tanstack/react-router";
export function ReferenceAccountEmpty({kind,title,description,action}:{kind:"inbox"|"voucher"|"seller";title:string;description:string;action?:string}){
  return <div className="reference-account-empty px-4 py-6 text-center">
    <div className="reference-empty-art mx-auto grid h-[100px] w-[100px] place-items-center rounded-full bg-card" aria-hidden="true">
      <svg width="78" height="78" viewBox="0 0 100 100" fill="none">
        {kind==="inbox"?<><path d="M12 41 47 10a5 5 0 0 1 6 0l35 31v42H12Z" fill="#ff9c08"/><path d="M12 41h76L50 70Z" fill="#ce7713"/><path d="m12 83 30-23h16l30 23" fill="#ffb64f"/><circle cx="87" cy="42" r="14" fill="#bbb" stroke="white" strokeWidth="3"/><text x="87" y="48" textAnchor="middle" fill="white" fontSize="18" fontWeight="700">0</text></>:kind==="voucher"?<g transform="rotate(-18 50 50)"><rect x="6" y="25" width="88" height="49" rx="2" fill="#f58c1c"/><path d="M72 25h22v49H72" fill="#ffb44a"/><path d="M6 49h88M39 25v49" stroke="white" strokeWidth="3"/><path d="M39 49c-24 0-23-24-8-12l8 12Zm0 0c0-25 22-22 13-8l-13 8Zm0 0c-22 0-20 25-6 11l6-11Zm0 0c20 0 19 23 7 11l-7-11Z" stroke="white" strokeWidth="3" strokeLinejoin="round"/><path d="M72 27v45" stroke="white" strokeWidth="2" strokeDasharray="6 4"/></g>:<><path d="M19 38h62v42H19Z" fill="#ffb54b"/><path d="M15 20h70l5 17H10Z" fill="#f58c1c"/><path d="M10 37h80v6c-3 8-10 8-14 0-4 8-11 8-15 0-4 8-11 8-15 0-4 8-11 8-15 0-4 8-11 8-15 0-3 6-6 3-6 0Z" fill="#d87e19"/><rect x="25" y="49" width="36" height="23" fill="white"/><rect x="66" y="49" width="10" height="31" fill="white"/><path d="M35 60l6-6m0 11 8-8" stroke="#ddd" strokeWidth="3"/><path d="M14 80h72v5H14Z" fill="#ca7516"/></>}
      </svg>
    </div>
    <h2 className="mt-4 text-xl font-medium">{title}</h2><p className="mt-4 text-base leading-tight">{description}</p>
    {action&&<Link to="/" className="reference-account-primary mt-6 flex min-h-12 w-full items-center justify-center rounded bg-primary px-3 text-base font-medium text-primary-foreground">{action}</Link>}
  </div>;
}
