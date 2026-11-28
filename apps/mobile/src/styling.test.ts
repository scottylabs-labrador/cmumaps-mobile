import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vite-plus/test";

describe("NativeWind native compilation", () => {
  test("emits native shadows, elevation, hairlines, and marker text shadows", () => {
    // Run in isolation: the preset selects native/web behavior when it is loaded.
    const output = execFileSync(
      process.execPath,
      [
        "-e",
        `
          const { createRequire } = require("node:module");
          const fs = require("node:fs");
          const tailwind = require("tailwindcss");
          const postcss = createRequire(require.resolve("tailwindcss"))("postcss");
          const { cssToReactNativeRuntime } = require("react-native-css-interop/css-to-rn");
          postcss([tailwind(require("./tailwind.config.js"))])
            .process(fs.readFileSync("global.css", "utf8"), { from: "global.css" })
            .then(({ css }) => {
              const { rules } = cssToReactNativeRuntime(Buffer.from(css));
              console.log(JSON.stringify(rules));
            })
            .catch((error) => { console.error(error); process.exitCode = 1; });
        `,
      ],
      {
        cwd: fileURLToPath(new URL("..", import.meta.url)),
        env: { ...process.env, NATIVEWIND_OS: "ios" },
        encoding: "utf8",
      },
    );
    const rules = JSON.parse(output);
    expect(rules["shadow-map-search"]).toBeDefined();
    expect(JSON.stringify(rules["shadow-map-search"])).toContain('"shadowRadius":8');
    expect(JSON.stringify(rules["shadow-map-search"])).toContain('"elevation":4');
    expect(JSON.stringify(rules["shadow-map-search"])).toContain('"shadowOffset","height"');
    expect(JSON.stringify(rules["border-b-hairline"])).toContain('"hairlineWidth"');
    expect(JSON.stringify(rules["[-rn-elevation:6]"])).toContain('"elevation":6');
    expect(JSON.stringify(rules["[-rn-elevation:8]"])).toContain('"elevation":8');
    const markerShadow = rules["[text-shadow:0_0_3px_rgba(255,255,255,0.95)]"];
    expect(JSON.stringify(markerShadow)).toContain('"textShadowRadius":3');
  });
});
