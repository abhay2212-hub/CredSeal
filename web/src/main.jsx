import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import Home from "./pages/Home.jsx";
import Setup from "./pages/Setup.jsx";
import Council from "./pages/Council.jsx";
import Issuer from "./pages/Issuer.jsx";
import Wallet from "./pages/Wallet.jsx";
import Verify from "./pages/Verify.jsx";
import Claim from "./pages/Claim.jsx";
import Print from "./pages/Print.jsx";
import { AppProvider, useApp } from "./lib/chain.js";
import { NetworkSelect, WalletButton } from "./components/ui.jsx";

const ROUTES = {
  "": { C: Home },
  verify: { C: Verify, label: "Verify" },
  wallet: { C: Wallet, label: "My credentials" },
  issuer: { C: Issuer, label: "Institutions" },
  council: { C: Council, label: "Accreditation" },
  setup: { C: Setup, label: "Setup" },
  claim: { C: Claim },
  v: { C: Verify },
  print: { C: Print },
};

function parseHash() {
  const h = window.location.hash.replace(/^#\/?/, "");
  const [pathPart, qs = ""] = h.split("?");
  const [path, ...rest] = pathPart.split("/");
  return { path: ROUTES[path] ? path : "", arg: rest.join("/"), params: new URLSearchParams(qs) };
}

function Shell() {
  const [route, setRoute] = useState(parseHash);
  const { ready } = useApp();
  useEffect(() => {
    const on = () => {
      setRoute(parseHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const { C } = ROUTES[route.path];
  if (route.path === "print") return <C arg={route.arg} />;
  return (
    <>
      <header className="topbar">
        <a className="brand" href="#/">
          <span className="brand-mark" aria-hidden="true" />
          CredSeal
        </a>
        <nav aria-label="Main">
          {Object.entries(ROUTES)
            .filter(([, r]) => r.label)
            .map(([k, r]) => (
              <a key={k} href={`#/${k}`} className={route.path === k || (k === "verify" && route.path === "v") ? "active" : ""} aria-current={route.path === k ? "page" : undefined}>
                {r.label}
              </a>
            ))}
        </nav>
        <div className="topbar-right">
          <NetworkSelect />
          <WalletButton />
        </div>
      </header>
      <main key={`${route.path}/${route.arg}`}>{ready ? <C params={route.params} arg={route.arg} path={route.path} /> : <p className="muted center">Loading…</p>}</main>
      <footer className="foot">
        <span>CredSeal · Ethereum · IPFS · React</span>
        <span>No personal data is ever written to the blockchain.</span>
      </footer>
    </>
  );
}

// reuse the root across hot reloads (dev) — avoids "createRoot called twice"
const root = (window.__credsealRoot ??= createRoot(document.getElementById("root")));
root.render(
  <StrictMode>
    <AppProvider>
      <Shell />
    </AppProvider>
  </StrictMode>,
);
