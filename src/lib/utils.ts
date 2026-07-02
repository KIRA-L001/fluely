// src/lib/utils.ts
// Class-name helper: merges conditional classes (clsx) and de-dupes conflicting
// Tailwind utilities (tailwind-merge). Accepts strings, arrays, objects, and
// falsy values.

import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}
