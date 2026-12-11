/** The server's AI assistant, used for handwriting and picture text, summaries and so on. Nothing leaves the phone until the person agrees. */
import type { Ctx } from './ctx';
import { aiRun, aiStatus, type AiRequest } from '../../src/sync/engine';

export const aiAgreed = async (c: Ctx) => (await c.repo.getSetting<boolean>('aiConsent', false)) === true;
export const agreeAi = (c: Ctx) => c.repo.setSetting('aiConsent', true);
export async function aiReady(c: Ctx): Promise<string | null> {
  if (!c.deps) return 'Sign in first.'; try { const s = await aiStatus(c.deps); return s.on ? null : 'The AI assistant is not turned on for your server.'; } catch (e) { return e instanceof Error ? e.message : 'Could not reach the server.'; }
}
export async function runAi(c: Ctx, req: AiRequest): Promise<{ text?: string; data?: unknown }> {
  if (!c.deps) throw new Error('Sign in first.'); if (!(await aiAgreed(c))) throw new Error('Agree to send this to your server first.'); return aiRun(c.deps, req);
}
