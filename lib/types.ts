export interface RecommendationResult {
  anime: {
    id: number;
    title: string;
    titleEnglish?: string;
    synopsis?: string;
    imageUrl: string;
    genres: string[];
    score?: number;
    year?: number;
    url: string;
  };
  books: Array<{
    key: string;
    title: string;
    authorNames: string[];
    firstPublishYear?: number;
    coverUrl?: string;
    subjects?: string[];
    openLibraryUrl: string;
  }>;
  translationMeta: {
    mappedSubjects: Array<{ subject: string; weight: number }>;
    excludedSubjects: string[];
    query: string;
  };
}
