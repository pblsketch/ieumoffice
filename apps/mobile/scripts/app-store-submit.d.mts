export const BUNDLE_ID: string
export const WHATS_NEW_DIR: string
export const APP_STORE_WHATS_NEW_MAX: number

export function appStoreLocale(fileLocale: string): string

export function readWhatsNew(dir?: string): Record<string, string>
