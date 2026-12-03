/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ['better-sqlite3'],
  // Dev server is opened as http://pix60:3000 or http://pix60.localhost — allow those hostnames for HMR.
  allowedDevOrigins: ['pix60', 'pix60.localhost'],
  async redirects() {
    return [
      { source: '/admindashboard', destination: '/dashboard', permanent: false },
      { source: '/admin', destination: '/dashboard', permanent: false },
      { source: '/admin/blog', destination: '/dashboard/blog', permanent: false },
      { source: '/admin/:path*', destination: '/dashboard', permanent: false },
      { source: '/studio/:path*', destination: '/dashboard', permanent: false },
    ]
  },
}

export default nextConfig
