export const MAX_SOURCE_LENGTH = 20_000;
export const MAX_CHARACTERS = 30;
export const MAX_SCENES = 60;
export const DEFAULT_ASPECT_RATIO = '16:9' as const;
export const DEFAULT_FPS = 24;

export const PROVIDERS = {
  google: { loginUrl: 'https://accounts.google.com/signin' },
  kling: { loginUrl: 'https://app.klingai.com/global' },
  elevenlabs: { loginUrl: 'https://elevenlabs.io/app/sign-in' },
} as const;
