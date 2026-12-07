// Meneruskan /ollama/* ke server Ollama lokal. Dengan cara ini browser hanya berbicara
// ke server Vite (satu asal), sehingga tidak ada masalah CORS, dan header Origin dibuang.
export default {
  server: {
    proxy: {
      "/ollama": {
        target: "http://localhost:11434",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/ollama/, ""),
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq) => proxyReq.removeHeader("origin"));
        },
      },
    },
  },
};
