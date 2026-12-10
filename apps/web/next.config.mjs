/** @type {import('next').NextConfig} */
const nextConfig = {
  // Paquets du monorepo livrés en TypeScript source.
  transpilePackages: ['@rebelote/tournament', '@rebelote/engine', '@rebelote/shared'],
}

export default nextConfig
