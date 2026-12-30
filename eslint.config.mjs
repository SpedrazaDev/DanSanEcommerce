import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTs from "eslint-config-next/typescript"

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.name='revalidateTag'][arguments.length<2]",
          message: "revalidateTag siempre lleva 2 argumentos: (tag, 'max') o (tag, { expire: 0 }).",
        },
        {
          selector: "CallExpression[callee.name=/^(revalidateTag|updateTag|cacheTag)$/] > Literal:first-child",
          message: "Los tags se nombran solo en lib/cache/tags.ts.",
        },
      ],
    },
  },
  globalIgnores([".next/**", ".open-next/**", ".wrangler/**", "out/**", "next-env.d.ts", "playwright-report/**", "test-results/**"]),
])
