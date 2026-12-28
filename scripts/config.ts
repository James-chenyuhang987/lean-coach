import path from 'node:path';
import type { CoachSettings } from '../src/core/types';
export const extensionRoot = path.resolve(__dirname, '..');
export const projectRoot = process.env.LEAN_COACH_PROJECT ?? path.resolve(extensionRoot, '../AI4Maths_副本/mathematics_in_lean');
export const testSettings: CoachSettings = { maxCandidates: 8, candidateTimeoutMs: 5000, initializationTimeoutMs: 60000, editDebounceMs: 400, loggingEnabled: false };
