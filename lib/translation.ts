export type SubjectWeight = { subject: string; weight: number };

export type TranslationResult = {
  mappedSubjects: SubjectWeight[];
  excludedSubjects: string[];
  query: string;
};

const EXCLUDE_SUBJECTS = [
  "manga",
  "graphic novels",
  "comic books",
  "light novels",
  "visual novels",
  "anime",
  "picture books",
  "juvenile fiction",
  "young adult fiction"
];

const GENRE_MAP: Record<string, SubjectWeight[]> = {
  "sci-fi": [
    { subject: "dystopian", weight: 0.9 },
    { subject: "time travel", weight: 0.8 },
    { subject: "cyberpunk", weight: 0.8 },
    { subject: "post-apocalyptic", weight: 0.7 },
    { subject: "science fiction", weight: 0.6 },
    { subject: "space opera", weight: 0.4 }
  ],
  psychological: [
    { subject: "psychological fiction", weight: 0.9 },
    { subject: "identity", weight: 0.7 },
    { subject: "mental illness", weight: 0.6 },
    { subject: "paranoia", weight: 0.6 },
    { subject: "unreliable narrator", weight: 0.5 }
  ],
  fantasy: [
    { subject: "epic fantasy", weight: 0.8 },
    { subject: "mythology", weight: 0.7 },
    { subject: "magic", weight: 0.7 },
    { subject: "heroic fantasy", weight: 0.6 },
    { subject: "fantasy", weight: 0.5 }
  ],
  adventure: [
    { subject: "quest", weight: 0.8 },
    { subject: "exploration", weight: 0.7 },
    { subject: "survival", weight: 0.6 },
    { subject: "adventure", weight: 0.5 }
  ],
  action: [
    { subject: "military fiction", weight: 0.7 },
    { subject: "war", weight: 0.6 },
    { subject: "thriller", weight: 0.6 },
    { subject: "revenge", weight: 0.5 }
  ],
  mystery: [
    { subject: "mystery", weight: 0.8 },
    { subject: "crime", weight: 0.7 },
    { subject: "detective", weight: 0.7 },
    { subject: "whodunit", weight: 0.6 }
  ],
  romance: [
    { subject: "romance", weight: 0.8 },
    { subject: "love stories", weight: 0.7 },
    { subject: "relationships", weight: 0.6 }
  ],
  drama: [
    { subject: "family life", weight: 0.7 },
    { subject: "friendship", weight: 0.6 },
    { subject: "coming of age", weight: 0.6 },
    { subject: "social life and customs", weight: 0.5 }
  ],
  thriller: [
    { subject: "thriller", weight: 0.8 },
    { subject: "suspense", weight: 0.7 },
    { subject: "conspiracy", weight: 0.6 },
    { subject: "crime", weight: 0.5 }
  ],
  horror: [
    { subject: "horror", weight: 0.9 },
    { subject: "supernatural", weight: 0.7 },
    { subject: "gothic", weight: 0.6 },
    { subject: "occult", weight: 0.6 }
  ],
  "slice of life": [
    { subject: "domestic fiction", weight: 0.8 },
    { subject: "everyday life", weight: 0.7 },
    { subject: "friendship", weight: 0.6 },
    { subject: "school life", weight: 0.5 }
  ],
  historical: [
    { subject: "historical fiction", weight: 0.9 },
    { subject: "history", weight: 0.6 },
    { subject: "biographical fiction", weight: 0.5 }
  ],
  supernatural: [
    { subject: "supernatural", weight: 0.8 },
    { subject: "occult", weight: 0.7 },
    { subject: "ghost stories", weight: 0.6 }
  ],
  comedy: [
    { subject: "humor", weight: 0.8 },
    { subject: "satire", weight: 0.6 },
    { subject: "comic novels", weight: 0.5 }
  ]
};

const CONFLICT_RULES: Array<{
  ifGenres: string[];
  boost?: Array<{ subject: string; weightDelta: number }>;
  downrank?: Array<{ subject: string; weightDelta: number }>;
}> = [
  {
    ifGenres: ["sci-fi", "psychological"],
    boost: [{ subject: "dystopian", weightDelta: 0.2 }],
    downrank: [{ subject: "space opera", weightDelta: -0.2 }]
  },
  {
    ifGenres: ["fantasy", "adventure"],
    boost: [{ subject: "quest", weightDelta: 0.2 }]
  },
  {
    ifGenres: ["mystery", "psychological"],
    boost: [{ subject: "unreliable narrator", weightDelta: 0.2 }]
  }
];

function normalizeGenre(genre: string) {
  return genre.trim().toLowerCase();
}

function buildQuery(subjects: SubjectWeight[]) {
  const topSubjects = subjects.slice(0, 4).map((entry) => entry.subject);
  const subjectClause = topSubjects
    .map((subject) => `"${subject}"`)
    .join(" OR ");
  const excludeClause = EXCLUDE_SUBJECTS.map((subject) => `"${subject}"`).join(
    " OR "
  );
  return `subject:(${subjectClause}) AND -subject:(${excludeClause})`;
}

export function translateGenres(genres: string[]): TranslationResult {
  const normalized = genres.map(normalizeGenre);
  const weightMap = new Map<string, number>();

  normalized.forEach((genre) => {
    const subjects = GENRE_MAP[genre];
    if (!subjects) return;
    subjects.forEach((entry) => {
      weightMap.set(entry.subject, (weightMap.get(entry.subject) ?? 0) + entry.weight);
    });
  });

  CONFLICT_RULES.forEach((rule) => {
    const match = rule.ifGenres.every((genre) => normalized.includes(genre));
    if (!match) return;
    rule.boost?.forEach((entry) => {
      weightMap.set(entry.subject, (weightMap.get(entry.subject) ?? 0) + entry.weightDelta);
    });
    rule.downrank?.forEach((entry) => {
      weightMap.set(entry.subject, (weightMap.get(entry.subject) ?? 0) + entry.weightDelta);
    });
  });

  const mappedSubjects = Array.from(weightMap.entries())
    .map(([subject, weight]) => ({ subject, weight }))
    .sort((a, b) => b.weight - a.weight);

  return {
    mappedSubjects,
    excludedSubjects: EXCLUDE_SUBJECTS,
    query: buildQuery(mappedSubjects)
  };
}
