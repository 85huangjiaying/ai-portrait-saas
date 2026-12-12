/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // pg / PGlite 含原生与 WASM 资源，不能被打包器改写路径
  serverExternalPackages: ["pg", "@electric-sql/pglite"],
  eslint: { ignoreDuringBuilds: true },
  // skills/ 在运行时以 fs 读取（风格 prompt 与职业照风格 JSON），
  // 无服务器部署时必须显式打进 API 函数包，否则线上读不到风格
  outputFileTracingIncludes: {
    "/api/**": ["./skills/**/*"],
    "/": ["./skills/**/*"],
  },
};

export default nextConfig;
