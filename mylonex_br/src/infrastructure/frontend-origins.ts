import type { AppConfig } from '../config.js';

export type FrontendOrigins = string | readonly string[];

export function frontendOrigins(config: AppConfig): string[] {
  return [...new Set([config.frontendOrigin, ...(config.additionalFrontendOrigins ?? [])])];
}

export function allowsFrontendOrigin(origins: FrontendOrigins, origin: string | undefined): boolean {
  return !origin || (typeof origins === 'string' ? origins === origin : origins.includes(origin));
}
