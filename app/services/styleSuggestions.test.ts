import { describe, expect, it } from 'vitest';
import { MAIN_STYLES } from '../data/genres';
import { GENRE_GLOSSES, STYLE_GLOSSES, STYLE_SUGGESTIONS, genreGloss, styleSuggestions } from './styleSuggestions';

describe('style suggestions', () => {
  it('offers Chinese instrument names without translating the engine prompt', () => {
    const choices = styleSuggestions('zh', MAIN_STYLES);
    for (const [value, label] of [["dizi","笛子"],["erhu","二胡"],["guqin","古琴"],["guzheng","古筝"],["hulusi","葫芦丝"],["sheng","笙"],["suona","唢呐"],["xiao","箫"],["yangqin","扬琴"]]) {
      expect(choices.filter(item => item.label === label)).toEqual([{ value, label }]);
    }
  });

  it('are style phrases, not tempos, weights, sentence fragments or the genres', () => {
    expect(STYLE_SUGGESTIONS.length).toBeGreaterThanOrEqual(398);
    expect(new Set(STYLE_SUGGESTIONS.map(phrase => phrase.toLowerCase())).size).toBe(STYLE_SUGGESTIONS.length);
    const genres = new Set(MAIN_STYLES.map(genre => genre.toLowerCase()));
    for (const phrase of STYLE_SUGGESTIONS) {
      expect(phrase).not.toMatch(/\bbpm\b|[():]/i);
      expect(phrase).not.toMatch(/^(a|an|and|with) /i);
      expect(phrase.split(' ').length).toBeLessThanOrEqual(5);
      expect(genres.has(phrase.toLowerCase()), phrase).toBe(false);
    }
  });

  it('gloss every phrase of the list in each language that has a file, and nothing else', () => {
    expect(Object.keys(STYLE_GLOSSES).sort()).toEqual(['hu', 'ja', 'ko', 'pt', 'ru', 'zh']);
    for (const [language, glosses] of Object.entries(STYLE_GLOSSES)) {
      expect([...glosses!.keys()], language).toEqual(STYLE_SUGGESTIONS);
      for (const [phrase, gloss] of glosses!) expect(gloss, `${language}: ${phrase}`).not.toBe('');
    }
  });

  it('gloss every genre of the studio in each language that has a file, and nothing else', () => {
    expect(Object.keys(GENRE_GLOSSES).sort()).toEqual(['hu', 'ja', 'ko', 'pt', 'ru', 'zh']);
    for (const [language, glosses] of Object.entries(GENRE_GLOSSES)) {
      expect([...glosses!.keys()], language).toEqual(MAIN_STYLES);
      for (const [genre, gloss] of glosses!) expect(gloss, `${language}: ${genre}`).not.toBe('');
    }
  });

  it('reach the Chinese genres from the genre list itself, glossed in Chinese', () => {
    // The genre list is what the model is positioned by, so a Chinese genre has
    // to be a genre and not only a loose phrase: the phrases cannot name a genre.
    const chinese = [
      'cantopop', 'chinese ballad', 'chinese epic rock', 'chinese folk', 'chinese jazz', 'chinese opera',
      'chinese pop', 'chinese r&b', 'chinese rock', 'chinese traditional', 'guofeng', 'national trend',
    ];
    for (const genre of chinese) {
      expect(MAIN_STYLES, genre).toContain(genre);
      expect(genreGloss(genre, 'zh'), genre).toBeTruthy();
      expect(STYLE_SUGGESTIONS, genre).not.toContain(genre);
    }
    expect(genreGloss('guofeng', 'zh')).toBe('国风');
    expect(genreGloss('cantopop', 'zh')).toBe('粤语流行');
    expect(genreGloss('chinese opera', 'zh')).toBe('中国戏曲');
    // the techniques the Chinese rule asks for are one pick away in the phrase list
    for (const phrase of ['guzheng glissando', 'pipa tremolo', 'erhu vibrato slides', 'dizi flutter tongue',
      'chinese percussion', 'opera-style vocal delivery', 'pentatonic melodic character', 'suona-driven chorus',
      'cantonese pop', 'cantonese rock', 'cantonese r&b', 'taiwanese hokkien pop', 'guofeng pop',
      'opera-pop crossover', 'mandarin hip hop', 'mandarin folk ballad']) {
      expect(STYLE_SUGGESTIONS, phrase).toContain(phrase);
      expect(STYLE_GLOSSES.zh?.get(phrase), phrase).toBeTruthy();
    }
  });

  it('show the gloss beside the English the model reads, the genres first', () => {
    expect(genreGloss('dubstep', 'zh')).toBe('回响贝斯');
    expect(genreGloss('dubstep', 'en')).toBeUndefined();
    const zh = styleSuggestions('zh', MAIN_STYLES);
    expect(zh).toHaveLength(MAIN_STYLES.length + STYLE_SUGGESTIONS.length);
    expect(zh[0]).toEqual({ value: MAIN_STYLES[0], label: genreGloss(MAIN_STYLES[0], 'zh') });
    expect(zh.find(item => item.value === 'male vocals')).toEqual({ value: 'male vocals', label: '男声演唱' });
    expect(styleSuggestions('ru', MAIN_STYLES).find(item => item.value === 'dubstep')).toEqual({ value: 'dubstep', label: 'дабстеп' });
    expect(styleSuggestions('en', MAIN_STYLES).every(item => item.label === undefined)).toBe(true);
  });
});
