import { ComicStyle, ContentType, BuiltinContentType } from '../types';
import { STYLE_META, STYLE_ORDER, CONTENT_STYLE_RECOMMENDATIONS, getStyleModifier } from './styles';

export function getRecommendedStyles(contentType?: ContentType, recommendFor?: string): ComicStyle[] {
  const genreRecommendations: Record<string, ComicStyle[]> = {
    shi: ["inkwash", "watercolor", "sketch"],
    ci: ["watercolor", "anime", "inkwash"],
    qu: ["chibi", "inkwash"],
    modern: ["anime", "watercolor", "sketch", "realistic"],
    novel: ["manga", "realistic", "inkwash", "watercolor"],
    historical: ["lianhuanhua", "inkwash", "realistic"],
    classic: ["lianhuanhua", "gongbi", "inkwash"],
    wuxia: ["inkwash", "lianhuanhua", "manga"],
    xianxia: ["inkwash", "anime", "watercolor"],
    romance: ["watercolor", "anime", "sketch"],
    scifi: ["anime", "realistic", "flat"],
    mystery: ["noir", "manga", "realistic"],
    fantasy: ["anime", "watercolor", "cartoon"],
  };
  const genreStyles = recommendFor ? genreRecommendations[recommendFor] ?? [] : [];
  const contentStyles = contentType ? CONTENT_STYLE_RECOMMENDATIONS[contentType as BuiltinContentType] ?? [] : [];
  return [...new Set([...genreStyles, ...contentStyles])];
}

export interface ConflictReport {
  hasConflict: boolean;
  conflicts: string[];
  cleanedPrompt: string;
}

export interface StyleStrategy {
  primary: ComicStyle;
  recommended: ComicStyle[];
  complementary: ComicStyle[];
  conflicts: ConflictReport;
  prompt: string;
}

export interface StrategyOptions {
  contentType?: ContentType;
  preferredStyle?: ComicStyle;
  prompt?: string;
  exclude?: ComicStyle[];
  limit?: number;
}

const COMPLEMENTS: Partial<Record<ComicStyle, ComicStyle[]>> = {
  flat: ['infographic', 'cartoon', 'pixel'],
  anime: ['chibi', 'cartoon', 'watercolor'],
  cartoon: ['chibi', 'flat', 'anime'],
  chibi: ['anime', 'cartoon', 'banana'],
  manga: ['sketch', 'inkwash', 'anime'],
  realistic: ['watercolor', 'sketch', 'inkwash'],
  watercolor: ['inkwash', 'sketch', 'anime'],
  sketch: ['manga', 'watercolor', 'inkwash'],
  inkwash: ['watercolor', 'lianhuanhua', 'sketch'],
  pixel: ['flat', 'infographic', 'cartoon'],
  infographic: ['flat', 'cartoon', 'banana'],
  banana: ['chibi', 'infographic', 'watercolor'],
  lianhuanhua: ['sketch', 'inkwash', 'woodcut'],
  gongbi: ['inkwash', 'watercolor', 'paperCut'],
  woodcut: ['sketch', 'manga', 'noir'],
  paperCut: ['flat', 'gongbi', 'woodcut'],
  noir: ['sketch', 'manga', 'realistic'],
  storybook: ['watercolor', 'banana', 'chibi'],
};

const validStyles = new Set<ComicStyle>(STYLE_ORDER);

export function recommendStyles(contentType?: ContentType, options: Pick<StrategyOptions, 'exclude' | 'limit'> = {}): ComicStyle[] {
  const configured = contentType && CONTENT_STYLE_RECOMMENDATIONS[contentType as BuiltinContentType];
  const source = configured ?? STYLE_ORDER;
  const excluded = new Set(options.exclude ?? []);
  const result = [...source, ...STYLE_ORDER].filter((style, index, all) => validStyles.has(style) && !excluded.has(style) && all.indexOf(style) === index);
  return options.limit === undefined ? result : result.slice(0, Math.max(0, options.limit));
}

export function getComplementaryStyles(style: ComicStyle, options: Pick<StrategyOptions, 'limit'> = {}): ComicStyle[] {
  const source = (COMPLEMENTS[style] ?? STYLE_ORDER.filter(item => item !== style))
    .filter(item => item !== style && validStyles.has(item));
  const result = source.filter((item, index) => source.indexOf(item) === index);
  return options.limit === undefined ? result : result.slice(0, Math.max(0, options.limit));
}

export function detectStyleConflicts(style: ComicStyle, prompt: string): ConflictReport {
  const terms = [...new Set((STYLE_META[style]?.negativePrompt ?? '').split(',').map(term => term.trim()).filter(term => term.length > 3))];
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const conflicts = terms.filter(term => new RegExp(`\\b${escape(term)}\\b`, 'i').test(prompt));
  let cleanedPrompt = prompt;
  for (const term of conflicts) cleanedPrompt = cleanedPrompt.replace(new RegExp(`\\b${escape(term)}\\b`, 'gi'), '');
  cleanedPrompt = cleanedPrompt.split(',').map(part => part.replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ');
  return { hasConflict: conflicts.length > 0, conflicts, cleanedPrompt };
}

export function createStyleStrategy(options: StrategyOptions = {}): StyleStrategy {
  const primary = options.preferredStyle && validStyles.has(options.preferredStyle) ? options.preferredStyle : recommendStyles(options.contentType, options)[0] ?? 'anime';
  const recommended = recommendStyles(options.contentType, { exclude: options.exclude, limit: options.limit });
  const complementary = getComplementaryStyles(primary, { limit: options.limit });
  const prompt = options.prompt ?? '';
  const conflicts = detectStyleConflicts(primary, prompt);
  const styledPrompt = [conflicts.cleanedPrompt, getStyleModifier(primary)].filter(Boolean).join(', ');
  return { primary, recommended, complementary, conflicts, prompt: styledPrompt };
}

const INCOMPATIBLE: [ComicStyle, ComicStyle, string][] = [
  ['inkwash','pixel','水墨晕染与像素硬边媒介冲突，适合转折格对比'],
  ['watercolor','pixel','水彩透明晕染与像素硬边不宜混合'],
  ['realistic','chibi','写实人体比例与 Q 版比例冲突'],
  ['realistic','flat','写实纵深与扁平色块冲突'],
  ['paperCut','realistic','剪纸平面轮廓与写实纵深冲突'],
];
export function getStyleCompatibility(
  style: ComicStyle,
  companionStyle: ComicStyle,
): { compatible: boolean; reason: string } {
  const conflict = INCOMPATIBLE.find(([a, b]) =>
    (a === style && b === companionStyle) || (b === style && a === companionStyle));
  return {
    compatible: !conflict,
    reason: conflict?.[2] ?? '辅助风格只借用笔触或配色，保留主风格的媒介与比例',
  };
}

export interface StyleRecommendationOptions {
  contentType?: ContentType;
  genre?: string;
  style?: ComicStyle;
}

export interface StyleRecommendation {
  style: ComicStyle;
  companionStyle: ComicStyle;
  stylePairingMode: 'supporting' | 'contrast';
  reason: string;
}

export function getStyleRecommendations(options: StyleRecommendationOptions = {}): StyleRecommendation[] {
  const genre = options.genre?.toLowerCase() ?? '';
  let choice: ComicStyle;
  if (/童话|儿童|fairy|children/.test(genre)) choice = 'storybook';
  else if (/悬疑|推理|惊悚|mystery|thriller/.test(genre)) choice = 'noir';
  else if (/历史|武侠|historical|history|wuxia/.test(genre)) choice = 'lianhuanhua';
  else if (/民俗|folklore/.test(genre)) choice = 'paperCut';
  else choice = options.contentType === 'poetry' ? 'inkwash' : options.contentType === 'novel' ? 'manga' : 'flat';
  const style = options.style ?? choice;
  return getComplementaryStyles(style).map(companionStyle => {
    const compatibility = getStyleCompatibility(style, companionStyle);
    return {
      style,
      companionStyle,
      stylePairingMode: compatibility.compatible ? 'supporting' : 'contrast',
      reason: `${options.genre ?? options.contentType ?? '知识表达'}适合${STYLE_META[style].label}，${compatibility.reason}`,
    };
  });
}

/**
 * Remove embedded modifier bundles even when the script model changes a few
 * adjectives. A single matching scene phrase is insufficient evidence.
 */
export function stripEmbeddedStyleGuidance(prompt: string): string {
  const clauses = splitPromptClauses(prompt);
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const tokens = (value: string) => new Set(normalize(value).split(' ').filter(Boolean));
  const clauseTokens = clauses.map(tokens);
  const removal = new Set<number>();

  for (const style of STYLE_ORDER) {
    const modifierClauses = getStyleModifier(style).split(',').map(value => value.trim()).filter(Boolean);
    const matched = clauses.map((clause, index) => {
      if (clause.includes('[') || clause.includes(']')) return false;
      return modifierClauses.some(modifier => {
        if (normalize(clause) === normalize(modifier)) return true;
        const expected = tokens(modifier);
        const actual = clauseTokens[index];
        const overlap = [...expected].filter(token => actual.has(token)).length;
        // Longer clauses permit minor wording changes without treating scene
        // sentences sharing one art-related word as style instructions.
        return overlap >= 3 && overlap / expected.size >= 0.7 && overlap / actual.size >= 0.7;
      });
    });
    const distinctive = matched.filter((match, index) => match && clauseTokens[index].size >= 3).length;
    if (distinctive < 2) continue;
    matched.forEach((match, index) => { if (match) removal.add(index); });
  }

  return clauses.filter((_, index) => !removal.has(index)).join(', ');
}

function splitPromptClauses(prompt: string): string[] {
  const clauses: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < prompt.length; index++) {
    if (prompt[index] === '[' || prompt[index] === '(') depth++;
    else if (prompt[index] === ']' || prompt[index] === ')') depth = Math.max(0, depth - 1);
    else if (prompt[index] === ',' && depth === 0) {
      clauses.push(prompt.slice(start, index).trim());
      start = index + 1;
    }
  }
  clauses.push(prompt.slice(start).trim());
  return clauses.filter(Boolean);
}
