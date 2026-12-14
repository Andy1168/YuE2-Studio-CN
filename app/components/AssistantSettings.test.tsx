import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { errorNoteStrings } from '../i18n/errorNote';
import { failureStrings } from '../i18n/failures';
import { AssistantExtras } from './AssistantSettings';

vi.mock('../context/I18nContext', () => ({ useI18n: () => ({ t: (key: string) => key, language: 'en' }) }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let client: QueryClient;

async function mount(engine: string) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={client}>
    <AssistantExtras engine={engine} />
  </QueryClientProvider>));
}

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('lets the user select and save the only discovered local model', async () => {
  vi.useFakeTimers();
  const base = 'http://localhost:1234/v1';
  const model = 'server-model';
  const fetchSettings = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/v1/assistant/local-models?')) return Response.json({ models: [model] });
    if (init?.method === 'PUT') return Response.json({});
    return Response.json({ local_base_url: base, local_model: null });
  });
  vi.stubGlobal('fetch', fetchSettings);
  await mount('local');
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  await act(async () => { await vi.advanceTimersByTimeAsync(1200); });

  const picker = host.querySelector<HTMLInputElement>('input[aria-label="assistantModel"]')!;
  expect(picker.value).toBe('');
  const writes = () => fetchSettings.mock.calls.filter(([, init]) => init?.method === 'PUT');
  expect(writes()).toHaveLength(0);

  await act(async () => picker.click());
  const option = document.querySelector<HTMLElement>('[role="option"]')!;
  expect(option.textContent).toBe(model);
  await act(async () => option.click());
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  expect(writes()).toHaveLength(1);
  expect(JSON.parse(writes()[0][1]!.body as string)).toEqual({
    provider: 'local', local_base_url: base, local_model: model,
  });
});

it('replays settings changes after a failed manual catalog refresh', async () => {
  let finishRefresh!: (response: Response) => void;
  const refresh = new Promise<Response>(resolve => { finishRefresh = resolve; });
  let model = { id: 'catalog/old', name: 'Old model', capabilities: ['prompt_enhancement'] };
  const readCatalog = vi.fn(() => Response.json({ models: [model] }));
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/v1/openrouter/catalog/refresh') return refresh;
    if (url === '/v1/openrouter/catalog') return readCatalog();
    return Response.json({});
  }));
  await mount('open_router');
  const refreshButton = [...host.querySelectorAll('button')].find(button => button.textContent === 'refresh')!;
  await act(async () => refreshButton.click());

  model = { ...model, id: 'catalog/new', name: 'New model' };
  await act(async () => {
    window.dispatchEvent(new Event('yue:settings-changed'));
    window.dispatchEvent(new Event('yue:settings-changed'));
  });
  expect(readCatalog).toHaveBeenCalledOnce();
  await act(async () => finishRefresh(Response.json({ error: 'Refresh failed' }, { status: 503 })));
  expect(readCatalog).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain(failureStrings.en.openRouterCatalog);
  expect(host.textContent).not.toContain('Refresh failed');
  const details = [...host.querySelectorAll('button')].find(button => button.textContent === errorNoteStrings.en.details)!;
  await act(async () => details.click());
  expect(host.textContent).toContain('Refresh failed');
  await act(async () => host.querySelector<HTMLInputElement>('input[aria-label="assistantModel"]')!.click());
  const options = [...document.querySelectorAll('[role="option"]')].map(option => option.textContent);
  expect(options).toContain('New model');
  expect(options).not.toContain('Old model');
});

it('fills the address of the service the person picks, and asks it for models only once its key is stored', async () => {
  vi.useFakeTimers();
  const asked: string[] = [];
  const fetchSettings = vi.fn(async (url: string, init?: RequestInit) => {
    asked.push(url);
    if (init?.method === 'PUT') return Response.json({});
    return Response.json({ local_base_url: null, local_model: null, local_api_key_set: false });
  });
  vi.stubGlobal('fetch', fetchSettings);
  await mount('local');
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });

  const provider = host.querySelector<HTMLInputElement>('input[aria-label="assistantProvider"]')!;
  await act(async () => provider.click());
  const deepseek = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(option => option.textContent === 'DeepSeek')!;
  await act(async () => deepseek.click());

  const base = host.querySelector<HTMLInputElement>('input[placeholder="http://127.0.0.1:1234/v1"]')!;
  expect(base.value).toBe('https://api.deepseek.com/v1');
  await act(async () => { await vi.advanceTimersByTimeAsync(1200); });

  const writes = fetchSettings.mock.calls.filter(([, init]) => init?.method === 'PUT');
  expect(writes).toHaveLength(1);
  expect(JSON.parse(writes[0][1]!.body as string)).toEqual({
    provider: 'local', local_base_url: 'https://api.deepseek.com/v1', local_model: null,
  });
  // a hosted service answers 401 until it has a key, so nothing was asked of it yet
  expect(asked.some(url => url.startsWith('/v1/assistant/local-models?'))).toBe(false);
});
