// Local previews can use an existing app's storage only on the same origin.
const configured = import.meta.env.VITE_FREEBASE_EXISTING_LIBRARY as string | undefined;
const candidate = configured ? new URL(configured, location.href) : undefined;
export const existingLibrary = candidate && ["http:", "https:"].includes(candidate.protocol) ? candidate : undefined;
export const sharedLibrary = existingLibrary && existingLibrary.origin === location.origin ? existingLibrary : undefined;
export const LUMBRAS_PGN = "https://lumbrasgigabase.com/en/download-area-en/";
