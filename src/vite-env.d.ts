/// <reference types="vite/client" />

declare module 'tz-lookup' {
  export default function timezone(latitude: number, longitude: number): string;
}
