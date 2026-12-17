/// <reference types="vite/client" />

import type { ZaiqApi } from "./types/zaiq";

declare global {
  interface Window {
    zaiqAPI: ZaiqApi;
  }
}

export {};
