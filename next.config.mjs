/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // The handbill route reads Ray's approved handbills from disk at request time.
    outputFileTracingIncludes: {
      "/api/handbill/[code]": ["./assets/handbills/**"],
      "/api/handbill/s/[code]": ["./assets/handbills/**"],
    },
  },
};

export default nextConfig;
