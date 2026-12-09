import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

// The browser talks to the API through this same-origin proxy, so the
// httpOnly refresh cookie stays first-party and no CORS setup is needed.
// Rewrites are resolved at build time, so container builds pass API_ORIGIN as a build arg.
const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:4100';

const nextConfig: NextConfig = {
  transpilePackages: ['@supportdesk/shared'],
  // Self-contained server for the Docker image; tracing starts at the
  // workspace root so the shared package and hoisted dependencies are included.
  output: 'standalone',
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
  },
};

export default nextConfig;
