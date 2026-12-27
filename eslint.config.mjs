import nextConfig from "eslint-config-next";

// eslint-config-next exposes the plugin through its own flat config, but
// rules added by this project's override still need an explicit plugin entry.
const reactHooksPlugin = nextConfig.find((config) => config.plugins?.["react-hooks"])?.plugins?.["react-hooks"];

const eslintConfig = [
  ...nextConfig,
  {
    plugins: reactHooksPlugin ? { "react-hooks": reactHooksPlugin } : undefined,
    rules: {
      // Pre-existing: project uses <img> widely; migrate to <Image> separately
      "@next/next/no-img-element": "off",
      // Pre-existing: many components access refs during render for derived state
      "react-hooks/refs": "warn",
      // Pre-existing: setState-in-effect patterns used for data fetching
      "react-hooks/set-state-in-effect": "warn",
      // Pre-existing: exhaustive-deps in complex subscription hooks
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    ignores: [".next/", ".worktrees/", "node_modules/", "data/", "public/output/"],
  },
];

export default eslintConfig;
