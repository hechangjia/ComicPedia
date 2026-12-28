import type { ComicStyle, NovelGenre, PoetryGenre, StylePairingMode } from "@/lib/types";

export interface CreationFormProps {
  initialTopic?: string;
  initialContent?: string;
  initialStyle?: ComicStyle;
  initialCompanionStyle?: ComicStyle;
  initialStylePairingMode?: StylePairingMode;
  initialPanelCount?: number;
  initialGenre?: NovelGenre | PoetryGenre;
  seriesId?: string;
}
