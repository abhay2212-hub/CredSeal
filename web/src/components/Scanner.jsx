import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";

function decodeImageData(img) {
  const c = document.createElement("canvas");
  const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  return jsQR(data.data, data.width, data.height, { inversionAttempts: "attemptBoth" })?.data || null;
}

export async function decodeQRFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    return decodeImageData(img);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Live camera QR scanner. Calls onResult(text) once. */
export default function Scanner({ onResult, onClose }) {
  const videoRef = useRef();
  const [err, setErr] = useState(null);
  useEffect(() => {
    let stream, raf, stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        const v = videoRef.current;
        v.srcObject = stream;
        await v.play();
        const tick = () => {
          if (stopped) return;
          if (v.readyState === v.HAVE_ENOUGH_DATA) {
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            ctx.drawImage(v, 0, 0);
            const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(d.data, d.width, d.height, { inversionAttempts: "dontInvert" });
            if (code?.data) {
              stopped = true;
              onResult(code.data);
              return;
            }
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        setErr("Camera unavailable. Allow camera access, or use “Scan from photo” instead.");
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onResult]);
  return (
    <div className="scanner" role="dialog" aria-label="Scan a QR code">
      {err ? <p className="notice notice-error">{err}</p> : <video ref={videoRef} playsInline muted />}
      <p className="small muted">Point the camera at the QR code on a certificate or phone screen.</p>
      <button className="btn ghost" onClick={onClose}>Close camera</button>
    </div>
  );
}
