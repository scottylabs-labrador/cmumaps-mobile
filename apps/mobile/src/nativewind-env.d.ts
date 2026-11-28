/// <reference types="nativewind/types" />

declare module "*.css";

// NativeWind v4 ships an empty declaration for its CommonJS Tailwind preset.
declare module "nativewind/preset" {
  const preset: import("tailwindcss").Config;
  export = preset;
}
