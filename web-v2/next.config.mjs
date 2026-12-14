/** @type {import('next').NextConfig} */
const nextConfig = {
  // The sandbox gateway sends a different Host header.
  allowedDevOrigins: ["*"],
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: false },
};

export default nextConfig;
