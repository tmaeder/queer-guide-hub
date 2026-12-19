/// <reference types="vite/client" />

declare module 'tz-lookup' {
  export default function timezone(latitude: number, longitude: number): string;
}

// scripts/vite/en-locale-split.ts — en.json split into startup and deferred parts.
declare module 'virtual:qg-en-core' {
  const strings: Record<string, unknown>;
  export default strings;
}
declare module 'virtual:qg-en-rest' {
  const strings: Record<string, unknown>;
  export default strings;
}
