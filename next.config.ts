import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Lesson uploads go through a Server Action. A whole lessons/ folder is
    // well under this; Vercel's hard request limit is 4.5 MB.
    serverActions: { bodySizeLimit: "4mb" },
  },
};

export default nextConfig;
