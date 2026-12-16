import { configDefaults, defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";

// Carrega .env.local para que testes de integração (Fase 2) enxerguem
// DATABASE_URL etc., do mesmo jeito que o Next.js faz em dev.
loadEnv({ path: ".env.local" });

/**
 * Testes que mudam estado GLOBAL do banco (hoje: o preço vigente dos planos,
 * docs/0013). Muitos testes de integração criam pedidos contando com o preço
 * padrão; se um preço cadastrado aparecesse no meio deles, falhariam sem
 * motivo. Por isso estes arquivos rodam num projeto à parte: DEPOIS de todos
 * os outros (`groupOrder`) e um arquivo por vez. Cada um limpa o que gravou.
 */
const ISOLATED_DB_TESTS = "src/**/*.isolated.integration.test.ts";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    // Padrão continua node (servidor, integração com banco, módulos puros).
    // Testes de componente pedem DOM caso a caso, com a diretiva
    // `@vitest-environment jsdom` no topo do arquivo — assim a suíte inteira
    // não paga o custo de montar um DOM.
    environment: "node",
    // `include` fica em cada projeto: com `extends: true`, um `include` na raiz
    // seria somado ao do projeto e os arquivos rodariam duas vezes.
    projects: [
      {
        extends: true,
        test: {
          name: "app",
          include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
          exclude: [...configDefaults.exclude, ISOLATED_DB_TESTS],
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: {
          name: "isolated-db",
          include: [ISOLATED_DB_TESTS],
          fileParallelism: false,
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
