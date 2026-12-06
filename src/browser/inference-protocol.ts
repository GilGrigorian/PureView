import type { PartLevel } from '../core/protection.ts';
import type { ModelStatus } from '../detection/engine.ts';
import type { AnalysisResult, ImageSource } from './messages.ts';

export type Scan = { type: 'analyze'; id: string; source: ImageSource; parts: PartLevel; priority: 0 | 1 | 2 };
export type Control = { type: 'cancel' | 'prioritize'; id: string };
export type InferenceCommand = Scan | Control | { type: 'status' };

export type InferenceTransport = {
  analyze(scan: Scan, signal: AbortSignal): Promise<AnalysisResult>;
  status(): Promise<ModelStatus>;
  control(command: Control): void;
};

export type WorkerRequest = { command: InferenceCommand; token?: number };
export type WorkerReply = { token: number; result: AnalysisResult | ModelStatus };
