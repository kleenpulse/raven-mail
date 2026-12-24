const MB = 1024 * 1024;

export const SEND_LIMITS = {
  vercel: { body: 4.5 * MB, budget: 4_200_000 },
  selfHosted: { body: 26 * MB, budget: 25_690_112 },
} as const;

export const MAX_FILES = 20;
