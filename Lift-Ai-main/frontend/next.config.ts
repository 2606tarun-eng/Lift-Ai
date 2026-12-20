import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Hide the dev-only floating badge so it never overlaps the workspace sidebar.
  devIndicators: false,
  // TODO(prod): if you prefer same-origin API calls, add rewrites() that proxy
  // "/api/v1/:path*" to `${process.env.NEXT_PUBLIC_API_BASE_URL}/api/v1/:path*`.
};

export default nextConfig;
