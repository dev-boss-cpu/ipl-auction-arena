/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@arena/shared'],
  reactStrictMode: true,
  output: 'standalone',
  outputFileTracingRoot: new URL('../../', import.meta.url).pathname,
  images: { unoptimized: true },
};
export default nextConfig;
