// Printable certificates (A4 landscape). Each carries a QR code that opens a verification link
// disclosing only what is printed on the paper.
import { useEffect, useState } from "react";
import { fieldLabel } from "../lib/format.js";
import { makePresentation } from "../lib/credseal.js";
import { sealJSON, verifyLink } from "../lib/ipfs.js";
import { QR } from "../components/ui.jsx";

const PRINTED = ["name", "degree", "major", "graduationDate"];

export default function Print() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        // handed over through localStorage (works across tabs), then kept in this tab only
        const handed = localStorage.getItem("credseal:print");
        if (handed) {
          sessionStorage.setItem("credseal:print", handed);
          localStorage.removeItem("credseal:print");
        }
        const docs = JSON.parse(sessionStorage.getItem("credseal:print") || "[]");
        if (!docs.length) throw new Error("Nothing to print. Open this page from My credentials or an issued batch.");
        const out = [];
        for (const d of docs) {
          const keys = PRINTED.filter((k) => k in d.credentialSubject);
          const pres = makePresentation(d, keys.length ? keys : Object.keys(d.credentialSubject).slice(0, 2));
          out.push({ doc: d, link: verifyLink((await sealJSON(pres)).token) });
        }
        setItems(out);
      } catch (e) {
        setError(e.message);
      }
    })();
  }, []);

  if (error) return <p className="print-msg">{error}</p>;
  if (!items) return <p className="print-msg">Preparing certificates and verification codes…</p>;

  return (
    <div className="print-root">
      <div className="print-bar no-print">
        <span>{items.length} certificate{items.length > 1 ? "s" : ""} ready. Use “Save as PDF” in the print dialog to get a PDF.</span>
        <button className="btn primary" onClick={() => window.print()}>Print / Save as PDF</button>
      </div>
      {items.map(({ doc, link }) => {
        const s = doc.credentialSubject;
        return (
          <section key={doc.id} className="sheet">
            <div className="sheet-inner">
              <p className="sheet-issuer">{doc.issuer?.name}</p>
              <p className="sheet-pre">This is to certify that</p>
              <h1 className="sheet-name">{s.name}</h1>
              <p className="sheet-pre">has been awarded the degree of</p>
              <h2 className="sheet-degree">{s.degree || doc.name}</h2>
              {s.major && <p className="sheet-major">in {s.major}</p>}
              <div className="sheet-foot">
                <div>
                  {s.graduationDate && <p><span>{fieldLabel("graduationDate")}</span> {s.graduationDate}</p>}
                  <p className="mono"><span>Credential</span> {doc.id.replace("urn:uuid:", "")}</p>
                </div>
                <div className="sheet-qr">
                  <QR text={link} size={130} />
                  <p>Scan to verify on the blockchain</p>
                </div>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
