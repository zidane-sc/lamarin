"use client";

import { useEffect } from "react";
import { reportClientBoundaryError } from "@/lib/monitoring/client-report";

export interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    console.error("[LamarInGlobalErrorBoundary]", error.digest ?? error.message);
    reportClientBoundaryError("global", error);
  }, [error]);

  return (
    <html lang="id">
      <body
        style={{
          margin: 0,
          backgroundColor: "#F5F7FA",
          color: "#111827",
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px 16px",
        }}
      >
        <main
          style={{
            width: "100%",
            maxWidth: "560px",
            backgroundColor: "#FFFFFF",
            border: "1px solid #E5E7EB",
            borderRadius: "16px",
            padding: "32px 24px",
            textAlign: "center",
            boxShadow: "0 10px 30px rgba(15, 23, 42, 0.06)",
          }}
        >
          <div
            style={{
              width: "48px",
              height: "48px",
              margin: "0 auto",
              borderRadius: "12px",
              border: "1px solid #FECDD3",
              backgroundColor: "#FFF1F2",
              color: "#BE123C",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "20px",
              fontWeight: 800,
            }}
          >
            !
          </div>
          <h1 style={{ marginTop: "20px", fontSize: "20px", fontWeight: 700, lineHeight: 1.3 }}>
            Terjadi Gangguan Kritis pada Aplikasi
          </h1>
          <p
            style={{
              marginTop: "10px",
              fontSize: "14px",
              lineHeight: 1.6,
              color: "#5B6779",
            }}
          >
            Sistem tidak dapat merender tata letak utama sementara waktu. Muat ulang halaman atau
            kembali ke beranda LamarIn.
          </p>
          <div
            style={{
              marginTop: "24px",
              display: "flex",
              flexWrap: "wrap",
              gap: "12px",
              justifyContent: "center",
            }}
          >
            <button
              type="button"
              onClick={reset}
              style={{
                minHeight: "44px",
                padding: "0 18px",
                borderRadius: "10px",
                border: "none",
                backgroundColor: "#0F766E",
                color: "#FFFFFF",
                fontSize: "14px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Muat Ulang Aplikasi
            </button>
            <a
              href="/"
              style={{
                minHeight: "44px",
                padding: "0 18px",
                borderRadius: "10px",
                border: "1px solid #CBD5E1",
                backgroundColor: "#FFFFFF",
                color: "#111827",
                fontSize: "14px",
                fontWeight: 600,
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
              }}
            >
              Kembali ke Beranda
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
