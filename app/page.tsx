'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { translateGenres } from '../lib/translation';
import type { RecommendationResult } from '../lib/types';

type JikanAnime = {
  mal_id: number;
  title: string;
  title_english?: string;
  synopsis?: string;
  year?: number;
  score?: number;
  url: string;
  images?: { jpg?: { image_url?: string } };
  genres?: Array<{ name: string }>;
};

type BookResult = RecommendationResult['books'][number];

const YA_SUBJECTS = [
  'juvenile fiction',
  'young adult fiction',
  'picture books',
];

function makeSeed() {
  return `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
}

function buildExcludeList(excluded: string[], includeYA: boolean) {
  if (includeYA) {
    return excluded.filter((subject) => !YA_SUBJECTS.includes(subject));
  }
  return excluded;
}

async function fetchBooks(options: {
  subjects?: string[];
  query?: string;
  exclude: string[];
  yearMin?: string;
  yearMax?: string;
  seed?: string;
}): Promise<BookResult[]> {
  const params = new URLSearchParams();
  if (options.query) params.set('query', options.query);
  if (options.subjects?.length)
    params.set('subjects', options.subjects.join(','));
  if (options.exclude.length) params.set('exclude', options.exclude.join(','));
  if (options.yearMin) params.set('yearMin', options.yearMin);
  if (options.yearMax) params.set('yearMax', options.yearMax);
  if (options.seed) params.set('seed', options.seed);

  const response = await fetch(`/api/books?${params.toString()}`);
  if (!response.ok) {
    let message = 'Failed to load book recommendations.';
    try {
      const payload = await response.json();
      if (payload?.error) {
        message = payload.error;
      }
    } catch {
      // no-op
    }
    throw new Error(message);
  }

  const booksData = await response.json();
  return (booksData?.docs ?? []).map((doc: any) => ({
    key: doc.key as string,
    title: doc.title as string,
    authorNames: (doc.author_name ?? []) as string[],
    firstPublishYear: doc.first_publish_year as number | undefined,
    coverUrl: doc.cover_i
      ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`
      : undefined,
    subjects: doc.subject as string[] | undefined,
    openLibraryUrl: `https://openlibrary.org${doc.key}`,
  }));
}

async function readApiError(response: Response, fallback: string) {
  try {
    const payload = await response.json();
    return payload?.error || payload?.message || fallback;
  } catch {
    return fallback;
  }
}

async function runPipeline(payload: {
  query: string;
  yearMin?: string;
  yearMax?: string;
  includeYA?: boolean;
  seed?: string;
}): Promise<RecommendationResult> {
  const searchResponse = await fetch(
    `/api/anime/search?query=${encodeURIComponent(payload.query)}`,
  );
  if (!searchResponse.ok) {
    throw new Error(await readApiError(searchResponse, 'Search failed.'));
  }

  const searchData = await searchResponse.json();
  const firstAnime: JikanAnime | undefined = searchData?.data?.[0];
  if (!firstAnime) {
    throw new Error('No anime found for that search.');
  }

  let anime: JikanAnime = firstAnime;

  if (firstAnime.mal_id) {
    const detailsResponse = await fetch(`/api/anime/${firstAnime.mal_id}`);
    if (detailsResponse.ok) {
      const detailsData = await detailsResponse.json();
      if (detailsData?.data) {
        anime = detailsData.data;
      }
    }
  }

  const genres = anime?.genres?.map((genre) => genre.name) ?? [];
  const translation = translateGenres(genres);

  const subjects = translation.mappedSubjects
    .slice(0, 4)
    .map((entry) => entry.subject);
  const exclude = buildExcludeList(
    translation.excludedSubjects,
    payload.includeYA ?? false,
  );
  const books = await fetchBooks({
    subjects,
    exclude,
    yearMin: payload.yearMin,
    yearMax: payload.yearMax,
    seed: payload.seed,
  });

  return {
    anime: {
      id: anime.mal_id,
      title: anime.title,
      titleEnglish: anime.title_english,
      synopsis: anime.synopsis,
      imageUrl: anime.images?.jpg?.image_url ?? '',
      genres,
      score: anime.score,
      year: anime.year,
      url: anime.url,
    },
    books,
    translationMeta: {
      mappedSubjects: translation.mappedSubjects,
      excludedSubjects: translation.excludedSubjects,
      query: translation.query,
    },
  };
}

export default function HomePage() {
  const [query, setQuery] = useState('');
  const [yearMin, setYearMin] = useState('');
  const [yearMax, setYearMax] = useState('');
  const [includeYA, setIncludeYA] = useState(false);
  const [base, setBase] = useState<Omit<RecommendationResult, 'books'> | null>(
    null,
  );
  const [books, setBooks] = useState<BookResult[]>([]);
  const [booksSeed, setBooksSeed] = useState(makeSeed);
  const [didPulseBooks, setDidPulseBooks] = useState(false);

  const searchMutation = useMutation({
    mutationFn: runPipeline,
    onSuccess: (result) => {
      setBase({ anime: result.anime, translationMeta: result.translationMeta });
      setBooks(result.books);
    },
  });

  const booksMutation = useMutation({
    mutationFn: fetchBooks,
    onSuccess: (data) => {
      setBooks(data);
      setDidPulseBooks(true);
    },
  });

  useEffect(() => {
    if (!didPulseBooks) return;
    const timeout = window.setTimeout(() => {
      setDidPulseBooks(false);
    }, 650);
    return () => window.clearTimeout(timeout);
  }, [didPulseBooks]);

  const result = base ? { ...base, books } : null;
  const topSubjects = useMemo(
    () => result?.translationMeta.mappedSubjects.slice(0, 5) ?? [],
    [result],
  );
  const maxSubjectWeight = useMemo(
    () => Math.max(...topSubjects.map((entry) => entry.weight), 1),
    [topSubjects],
  );

  const applyFilters = async (
    subjectsOverride?: string[],
    includeYAOverride?: boolean,
    seedOverride?: string,
  ) => {
    if (!result) return;
    const subjects =
      subjectsOverride ??
      result.translationMeta.mappedSubjects
        .slice(0, 4)
        .map((entry) => entry.subject);
    const exclude = buildExcludeList(
      result.translationMeta.excludedSubjects,
      includeYAOverride ?? includeYA,
    );
    await booksMutation.mutateAsync({
      subjects,
      exclude,
      yearMin: yearMin || undefined,
      yearMax: yearMax || undefined,
      seed: seedOverride ?? booksSeed,
    });
  };

  const resetFilters = () => {
    setYearMin('');
    setYearMax('');
    setIncludeYA(false);
    if (result) {
      applyFilters(undefined, false);
    }
  };

  const moreLikeThis = async (book: BookResult) => {
    if (!result) return;
    const rawSubjects = book.subjects ?? [];
    const excludeForMore = buildExcludeList(
      result.translationMeta.excludedSubjects,
      includeYA,
    );
    const filtered = rawSubjects.filter(
      (subject) => !excludeForMore.includes(subject.toLowerCase()),
    );
    const subjects = filtered.length
      ? filtered.slice(0, 4)
      : result.translationMeta.mappedSubjects
          .slice(0, 4)
          .map((entry) => entry.subject);
    await applyFilters(subjects);
  };

  const rerollBooks = async () => {
    if (!result) return;
    const nextSeed = makeSeed();
    setBooksSeed(nextSeed);
    await applyFilters(undefined, undefined, nextSeed);
  };

  return (
    <main>
      <div className='page'>
        <section className='hero-panel'>
          <div className='hero-copy'>
            <p className='kicker'>Anime x Literature Intelligence</p>
            <h1 className='title title-brand'>
              <img className='title-icon' src='/favicon.ico' alt='AniRead logo' />
              <span>AniRead - Literary Roots Explorer</span>
            </h1>
            <p className='subtitle'>
              Find books that share the narrative DNA of your favorite anime.
            </p>
          </div>
          <form
            className='search'
            onSubmit={(event) => {
              event.preventDefault();
              if (!query.trim()) return;
              const nextSeed = makeSeed();
              setBooksSeed(nextSeed);
              searchMutation.mutate({
                query: query.trim(),
                yearMin: yearMin || undefined,
                yearMax: yearMax || undefined,
                includeYA,
                seed: nextSeed,
              });
            }}
          >
            <input
              placeholder='Search an anime title (ex: Psycho-Pass)'
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <button className='button-primary' type='submit'>
              {searchMutation.isPending ? 'Exploring...' : 'Explore'}
            </button>
          </form>
        </section>

        {searchMutation.isError ? (
          <div className='notice'>
            {(searchMutation.error as Error)?.message ??
              'Something went wrong.'}
          </div>
        ) : null}

        {searchMutation.isPending ? (
          <div className='loading-overlay' role='status' aria-live='polite'>
            <div className='loading-card'>
              <span className='loading-orb' aria-hidden='true' />
              <p className='loading-title'>Exploring story constellations...</p>
              <p className='loading-copy'>
                Summoning your next page-turner from the anime multiverse.
              </p>
            </div>
          </div>
        ) : null}

        {searchMutation.isPending && !result ? (
          <div className='dashboard dashboard-loading'>
            <section className='tile tile-anime skeleton-block' />
            <section className='tile tile-translation skeleton-block' />
            <section className='tile tile-filters skeleton-block' />
            <section className='tile tile-books skeleton-block' />
          </div>
        ) : null}

        {result ? (
          <div className='dashboard fade-in'>
            <section
              className='tile tile-anime stagger'
              style={{ animationDelay: '20ms' }}
            >
              <h2 className='section-title'>Anime Root</h2>
              <div className='card card-depth-2'>
                {result.anime.imageUrl ? (
                  <img
                    className='cover'
                    src={result.anime.imageUrl}
                    alt={result.anime.title}
                  />
                ) : null}
                <h3>{result.anime.titleEnglish || result.anime.title}</h3>
                <div className='meta'>
                  {result.anime.year ? `${result.anime.year} · ` : ''}
                  {result.anime.score ? `Score ${result.anime.score}` : ''}
                </div>
                <p className='meta'>{result.anime.synopsis}</p>
                <div>
                  {result.anime.genres.map((genre) => (
                    <span className='pill' key={genre}>
                      {genre}
                    </span>
                  ))}
                </div>
                <div className='card-actions'>
                  <a className='link' href={result.anime.url} target='_blank'>
                    View on MyAnimeList
                  </a>
                </div>
              </div>
            </section>

            <section
              className='tile tile-translation stagger'
              style={{ animationDelay: '100ms' }}
            >
              <h2 className='section-title'>Story DNA Breakdown</h2>
              <div className='card card-depth-1 translation-card'>
                {topSubjects.length ? (
                  <>
                    <div className='subject-list'>
                      {topSubjects.map((entry, index) => {
                        const ratio = Math.min(
                          entry.weight / maxSubjectWeight,
                          1,
                        );
                        const width = `${Math.max(18, Math.round(ratio * 100))}%`;
                        return (
                          <div
                            className={`subject-row ${index < 3 ? 'subject-row-leading' : ''}`}
                            key={entry.subject}
                          >
                            <div className='subject-head'>
                              <span className='subject-rank'>#{index + 1}</span>
                              <span className='subject-name'>
                                {entry.subject}
                              </span>
                              <span className='subject-score'>
                                {entry.weight.toFixed(2)}
                              </span>
                            </div>
                            <div className='subject-bar'>
                              <span
                                className='subject-fill'
                                style={{ width }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className='notice'>No subjects mapped yet.</div>
                )}
              </div>
            </section>

            <section
              className='tile tile-filters stagger'
              style={{ animationDelay: '180ms' }}
            >
              <h2 className='section-title'>Filters</h2>
              <div className='filters card-depth-1'>
                <div className='filters-row'>
                  <label className='filter-field'>
                    <div className='meta'>Year from</div>
                    <input
                      type='number'
                      min={1800}
                      max={2026}
                      value={yearMin}
                      onChange={(event) => setYearMin(event.target.value)}
                      placeholder='1980'
                    />
                  </label>
                  <label className='filter-field'>
                    <div className='meta'>Year to</div>
                    <input
                      type='number'
                      min={1800}
                      max={2026}
                      value={yearMax}
                      onChange={(event) => setYearMax(event.target.value)}
                      placeholder='2024'
                    />
                  </label>
                  <label className='toggle'>
                    <input
                      type='checkbox'
                      checked={includeYA}
                      onChange={(event) => setIncludeYA(event.target.checked)}
                    />
                    Include YA / Children
                  </label>
                </div>
                <div className='filters-row'>
                  <button
                    className='button-secondary'
                    type='button'
                    onClick={() => applyFilters()}
                    disabled={booksMutation.isPending}
                  >
                    {booksMutation.isPending ? 'Updating...' : 'Apply filters'}
                  </button>
                  <button
                    className='button-ghost'
                    type='button'
                    onClick={resetFilters}
                  >
                    Reset
                  </button>
                  <button
                    className='button-ghost'
                    type='button'
                    onClick={rerollBooks}
                    disabled={booksMutation.isPending}
                  >
                    Re-roll
                  </button>
                </div>
              </div>
              {booksMutation.isError ? (
                <div className='notice'>
                  {(booksMutation.error as Error)?.message ??
                    'Failed to update books.'}
                </div>
              ) : null}
            </section>

            <section
              className={`tile tile-books stagger ${didPulseBooks ? 'pulse-refresh' : ''}`}
              style={{ animationDelay: '240ms' }}
            >
              <h2 className='section-title'>Book Recommendations</h2>
              <div
                className={`grid books-grid ${booksMutation.isPending ? 'is-updating' : ''}`}
              >
                {result.books.map((book, index) => (
                  <div
                    className={`card card-depth-1 book-card ${index < 2 ? 'book-card-featured' : ''}`}
                    key={book.key}
                  >
                    {book.coverUrl ? (
                      <img
                        className='cover'
                        src={book.coverUrl}
                        alt={book.title}
                      />
                    ) : null}
                    <h3>
                      <a
                        className='link'
                        href={book.openLibraryUrl}
                        target='_blank'
                      >
                        {book.title}
                      </a>
                    </h3>
                    <div className='meta'>
                      {book.authorNames?.[0] ?? 'Unknown author'}
                      {book.firstPublishYear
                        ? ` · ${book.firstPublishYear}`
                        : ''}
                    </div>
                    <div>
                      {(book.subjects ?? [])
                        .slice(0, 3)
                        .map((subject, subjectIndex) => (
                          <span
                            className={`pill ${subjectIndex === 0 ? 'pill-emphasis' : ''}`}
                            key={subject}
                          >
                            {subject}
                          </span>
                        ))}
                    </div>
                    <div className='card-actions'>
                      <button
                        className='button-primary'
                        type='button'
                        onClick={() => moreLikeThis(book)}
                        disabled={booksMutation.isPending}
                      >
                        More like this
                      </button>
                      <a
                        className='button-primary'
                        href={book.openLibraryUrl}
                        target='_blank'
                        rel='noreferrer'
                      >
                        Details
                      </a>
                    </div>
                  </div>
                ))}
                {booksMutation.isPending
                  ? Array.from({ length: 3 }).map((_, idx) => (
                      <div
                        className='card skeleton-block'
                        key={`skeleton-${idx}`}
                      />
                    ))
                  : null}
              </div>
            </section>
          </div>
        ) : searchMutation.isPending ? null : (
          <div className='notice'>
            Enter an anime title to see the translation and book list.
          </div>
        )}
      </div>
    </main>
  );
}
