import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Lesson uploads go through a Server Action. A whole lessons/ folder is
    // well under this; Vercel's hard request limit is 4.5 MB.
    serverActions: { bodySizeLimit: "4mb" },
  },
  // The game (/play) runs Python in the browser. To stop an endless loop it needs shared memory, which browsers only
  // give to pages sent with these two headers. Only the game's own addresses get them.
  async headers() {
    const isolated = [
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
    ];
    return ["/play/:path*", "/game/:path*"].map((source) => ({ source, headers: isolated }));
  },
};

export default nextConfig;
