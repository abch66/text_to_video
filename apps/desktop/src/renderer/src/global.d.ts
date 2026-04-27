import type { API } from '../../preload/index.js';

declare global {
  interface Window {
    api: API;
  }
}

export {};
