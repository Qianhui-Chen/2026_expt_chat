/** Separate frontend hosting can set the backend origin at build time. */
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");

export function apiUrl(path: string): string {
  return API_BASE_URL + path;
}
