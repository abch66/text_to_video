export type { VideoGenAdapter, VideoGenRequest, VideoGenResult, VideoProvider } from './types.js';
export { VideoStorage, type VideoStorageConfig, type VideoStorageWriteRequest } from './video-storage.js';
export { KlingStubAdapter, Veo3StubAdapter, type KlingStubAdapterOptions } from './kling-stub.js';
export { buildStubMp4, seedFromString } from './stub-mp4.js';
export {
  VideoService,
  buildSceneVideoPrompt,
  type SceneVideoContext,
  type SceneVideoSink,
  type VideoServiceConfig,
  type VideoAccountPoolLike,
  type AdapterFactoryArgs,
  type RenderSceneVideoOptions,
  type RenderSceneVideoResult,
  type RenderSceneVideoError,
  type VideoStatus,
} from './video-service.js';
