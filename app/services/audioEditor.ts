/**
 * AudioMass, the studio's audio editor.
 *
 * The editor is a page of static files the local service already serves, and
 * it reaches the studio's media through the same address. Inside the desktop
 * shell it belongs in a window of the studio, like the visualiser; in a plain
 * browser, which has no such window to make, it keeps opening in a tab.
 */

import { invoke } from '@tauri-apps/api/core';
import { apiUrl } from './apiBase';
import { isDesktop, openExternal } from './externalLinks';

/** Opens the editor on one audio file, given as an absolute URL. */
export async function openAudioEditor(audioUrl: string): Promise<void> {
  const supported = ['en', 'ru', 'zh', 'ja', 'ko', 'pt'];
  const stored = window.localStorage.getItem('language');
  const shown = document.documentElement.lang?.split('-')[0];
  const browserLanguage = window.navigator.language?.split('-')[0];
  // The editor has strings for the studio's languages, so it opens in the one
  // the window is already showing; a language it has none for falls back to
  // the browser's, and then to the editor's own default.
  const language = [stored, shown].find((code): code is string => !!code && supported.includes(code))
    ?? (browserLanguage && supported.includes(browserLanguage) ? browserLanguage : '');
  // English is the editor's own default, so only a language that differs from it is named.
  const languageQuery = language && language !== 'en' ? `&lang=${language}` : '';
  const url = apiUrl(`/editor/index.html?audioUrl=${encodeURIComponent(audioUrl)}${languageQuery}`);
  if (isDesktop()) {
    try {
      await invoke('open_audio_editor_window', { url });
      return;
    } catch (error) {
      // A shell too old for the command still edits the file, just in a tab.
      console.error('The audio editor window did not open:', error);
    }
  }
  await openExternal(url);
}
