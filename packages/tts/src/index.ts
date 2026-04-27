export type { TtsAdapter, TtsRequest, TtsResult, TtsProvider, VoiceTraits } from './types.js';
export {
  AudioStorage,
  type AudioStorageConfig,
  type AudioStorageWriteRequest,
} from './audio-storage.js';
export { buildWav, estimateSpeechDurationSec, type WavOptions } from './wav.js';
export { StubTtsAdapter, type StubTtsAdapterOptions } from './stub-adapter.js';
export {
  ElevenLabsWebAdapter,
  type ElevenLabsWebAdapterOptions,
  isElevenLabsLoggedIn,
} from './elevenlabs-web.js';
export {
  SceneTtsService,
  type SceneTtsContext,
  type SceneTtsDialogueInput,
  type SceneTtsSink,
  type SceneTtsServiceConfig,
  type RenderSceneAudioResult,
  type RenderSceneAudioError,
  type AudioStatus,
  type TtsAccountPoolLike,
  type AdapterFactoryArgs,
} from './scene-tts-service.js';
