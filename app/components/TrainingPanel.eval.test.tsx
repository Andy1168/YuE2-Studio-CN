import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TrainingPanel } from './TrainingPanel';

vi.mock('../context/I18nContext', () => ({
  useI18n: () => ({ t: (key: string) => key, tt: (key: string) => key, songCount: String, language: 'en' }),
}));

const baseState = {
  pack: [], pack_ready: true, card_trains: true, listen: { ready: true },
  recipe_defaults: {}, recipe_fields: [],
  datasets: [
    { id: 'train-set', name: 'Core Train', trigger: 't1', items: [{ id: 'a', title: 'A', artist: '', style: 'Mandarin, pop', lyrics: '[Verse 1]\nline', instrumental: false, file: 'a.wav', source: '', lyrics_source: '', seconds: 10, lyrics_state: 'done', style_state: 'done' }] },
    { id: 'val-set', name: 'Core Val', trigger: 't2', items: [{ id: 'b', title: 'B', artist: '', style: 'Mandarin, pop', lyrics: '[Verse 1]\nline', instrumental: false, file: 'b.wav', source: '', lyrics_source: '', seconds: 10, lyrics_state: 'done', style_state: 'done' }] },
  ],
  runs: [] as any[],
};

const run = (patch: Record<string, unknown> = {}) => ({
  id: 'run-1', dataset_id: 'train-set', dataset_name: 'Core Train', name: 'My run', trigger: 't1',
  engine: 'yue2-cpp', status: 'done', stage: null, stages: ['latents', 'codes', 'scores', 'prepare', 'train'],
  recipe: { preset: 'tuned', steps: 6, save_every: 6, seed: 42 },
  steps: [{ step: 6, loss: 3.1 }], checkpoints: [6], installed: [], evaluable: true,
  evaluations: [] as any[],
  ...patch,
});

async function mount(state: unknown, handler: (url: string, init?: RequestInit) => Promise<Response> | Response | undefined = () => undefined) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const answered = await handler(url, init);
    if (answered) return answered;
    return Response.json(url === '/v1/training' ? state : {});
  });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<QueryClientProvider client={new QueryClient()}><TrainingPanel /></QueryClientProvider>));
  const openRun = async () => {
    const card = [...host.querySelectorAll('button')].find(node => node.textContent?.includes('Core Train'));
    await act(async () => card!.click());
    const tab = [...host.querySelectorAll('button')].find(node => node.textContent?.includes('trainingStepResult'));
    await act(async () => tab!.click());
  };
  const unmount = async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); };
  return { host, calls, unmount, openRun };
}

it('evaluates the latest checkpoint on the held-out dataset and shows base vs adapted readings', async () => {
  const evaluated = {
    ...run(),
    evaluations: [{
      id: 'eval-1', dataset_id: 'val-set', dataset_name: 'Core Val', checkpoint_step: 6, state: 'done',
      started_at: '1', finished_at: '2', items: [],
      summary: { items: 10, ar_ce_mean_base: 4.2, ar_ce_mean_adapted: 3.9, nar_mse_mean_base: 1.0, nar_mse_mean_adapted: 1.01, ar_ce_delta_pct: -7.14, nar_mse_delta_pct: 1.0, step: 6 },
    }],
  };
  let current = baseState;
  const { host, calls, unmount, openRun } = await mount(null, (url, init) => {
    if (url === '/v1/training/runs/run-1/checkpoints/6/eval' && init?.method === 'POST') {
      current = { ...baseState, runs: [evaluated] };
      return Response.json(evaluated);
    }
    if (url === '/v1/training') return Response.json({ ...current, runs: current.runs.length ? current.runs : [run()] });
    return undefined;
  });
  try {
    await openRun();
    const button = [...host.querySelectorAll('button')].find(node => node.textContent?.includes('Evaluate held-out set')) as HTMLButtonElement;
    expect(button).toBeDefined();
    expect(button.disabled).toBe(false);
    await act(async () => button.click());
    const post = calls.find(call => call.url === '/v1/training/runs/run-1/checkpoints/6/eval');
    expect(post?.init?.method).toBe('POST');
    expect(JSON.parse(String(post?.init?.body))).toEqual({ dataset_id: 'val-set' });
    const item = host.querySelector('[data-evaluation="eval-1"]');
    expect(item?.textContent).toContain('Core Val');
    expect(item?.textContent).toContain('4.2000 → 3.9000');
    expect(item?.textContent).toContain('-7.14%');
    expect(item?.textContent).toContain('1.0100');
  } finally { await unmount(); }
});

it('disables the evaluation button while the run is going or no held-out dataset exists', async () => {
  const state = { ...baseState, datasets: [baseState.datasets[0]], runs: [run({ status: 'running' })] };
  const { host, unmount, openRun } = await mount(state);
  try {
    await openRun();
    const button = [...host.querySelectorAll('button')].find(node => node.textContent?.includes('Evaluate held-out set')) as HTMLButtonElement;
    expect(button).toBeDefined();
    expect(button.disabled).toBe(true);
    expect(host.textContent).toContain('Measure the held-out set on its dataset page once');
  } finally { await unmount(); }
});
