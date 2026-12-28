import type { ComicStyle, NovelGenre, PoetryGenre, StylePairingMode } from "@/lib/types";

export interface CreationFormProps {
  initialTopic?: string;
  initialContent?: string;
  fromTemplate?: boolean;
  initialStyle?: ComicStyle;
  initialCompanionStyle?: ComicStyle;
  initialStylePairingMode?: StylePairingMode;
  initialPanelCount?: number;
  initialGenre?: NovelGenre | PoetryGenre;
  seriesId?: string;
}
