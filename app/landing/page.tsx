"use client";
import { useEffect } from "react";

export default function LandingPage() {
  useEffect(() => {
    // Load landing page scripts after component mounts
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "/fonts/fonts.css";
    document.head.appendChild(link);
  }, []);

  return (
    <div
      dangerouslySetInnerHTML={{
        __html: `<script>
          fetch('/landing.html')
            .then(r => r.text())
            .then(html => {
              document.open();
              document.write(html);
              document.close();
            });
        </script>`
      }}
    />
  );
}