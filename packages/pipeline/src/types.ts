// Pipeline types — stage-by-stage E2E render of a chapter.

export type PipelineStage =
  | 'keyframes'
  | 'video'
  | 'audio'
  | 'lipsync'
  | 'compose';

export type SceneStageStatus = 'pending' | 'running' | 'done' | 'skipped' | 'failed';

export interface PipelineSceneState {
  sceneId: string;
  orderIndex: number;
  title: string;
  durationHintSec: number;
  visualMode: '2d' | '3d' | 'live_action';
  /** Key paths populated as the pipeline progresses. */
  keyframeStartPath?: string | null;
  keyframeEndPath?: string | null;
  videoPath?: string | null;
  audioPath?: string | null;
  finalScenePath?: string | null;
  /** Status per stage. */
  stages: Record<PipelineStage, SceneStageStatus>;
  errors: { stage: PipelineStage; message: string }[];
}

export interface PipelineProgressEvent {
  type:
    | 'pipeline_start'
    | 'pipeline_done'
    | 'pipeline_failed'
    | 'scene_stage_start'
    | 'scene_stage_done'
    | 'scene_stage_skipped'
    | 'scene_stage_failed'
    | 'compose_progress';
  sceneId?: string;
  stage?: PipelineStage;
  message?: string;
  /** 0..1 fraction (compose_progress). */
  progress?: number;
  outputPath?: string;
}

export interface PipelineResult {
  outputPath: string;
  scenesRendered: number;
  scenesFailed: number;
  totalDurationSecHint: number;
}
