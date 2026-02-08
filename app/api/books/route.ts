import { NextResponse } from "next/server";

function buildQuery(subjects: string[], exclude: string[]) {
  const subjectClause = subjects.map((subject) => `"${subject}"`).join(" OR ");
  const excludeClause = exclude.map((subject) => `"${subject}"`).join(" OR ");
  return `subject:(${subjectClause}) AND -subject:(${excludeClause})`;
}

function withYearRange(query: string, yearMin?: string | null, yearMax?: string | null) {
  if (!yearMin && !yearMax) return query;
  const min = yearMin || "1800";
  const max = yearMax || "2026";
  return `${query} AND first_publish_year:[${min} TO ${max}]`;
}

function hashSeed(seed: string) {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededShuffle<T>(items: T[], seed: string) {
  const next = [...items];
  let state = hashSeed(seed) || 1;

  for (let i = next.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [next[i], next[j]] = [next[j], next[i]];
  }

  return next;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const subjectsParam = searchParams.get("subjects");
  const excludeParam = searchParams.get("exclude");
  const queryParam = searchParams.get("query");
  const yearMin = searchParams.get("yearMin");
  const yearMax = searchParams.get("yearMax");
  const seed = searchParams.get("seed") || "default";

  if (!subjectsParam && !queryParam) {
    return NextResponse.json({ error: "Missing subjects" }, { status: 400 });
  }

  const subjects = subjectsParam ? subjectsParam.split(",").filter(Boolean) : [];
  const exclude = excludeParam ? excludeParam.split(",").filter(Boolean) : [];
  const baseQuery = queryParam || buildQuery(subjects, exclude);
  const query = withYearRange(baseQuery, yearMin, yearMax);

  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(
    query
  )}&limit=60&fields=key,title,author_name,first_publish_year,subject,cover_i`;
  const response = await fetch(url, { next: { revalidate: 86400 } });

  if (!response.ok) {
    return NextResponse.json({ error: "Open Library request failed" }, { status: 502 });
  }

  const data = await response.json();
  const docs = Array.isArray(data?.docs) ? data.docs : [];
  const uniqueDocs = Array.from(
    new Map(docs.map((doc: { key: string }) => [doc.key, doc])).values()
  );
  const randomized = seededShuffle(uniqueDocs, seed).slice(0, 8);

  return NextResponse.json({
    ...data,
    docs: randomized,
    seed,
    poolCount: uniqueDocs.length,
    shownCount: randomized.length
  });
}
