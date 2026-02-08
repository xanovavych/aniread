import { NextResponse } from "next/server";

type UpstreamFailure = {
  status?: number;
  error: string;
};

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function parseError(response: Response, fallback: string) {
  try {
    const payload = await response.json();
    return payload?.message || payload?.error || fallback;
  } catch {
    return fallback;
  }
}

async function searchJikan(query: string): Promise<{ data?: unknown; failure?: UpstreamFailure }> {
  const url = `https://api.jikan.moe/v4/anime?q=${encodeURIComponent(query)}&limit=1`;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, { next: { revalidate: 3600 } });
      if (response.ok) {
        return { data: await response.json() };
      }

      const error = await parseError(response, "Jikan request failed");
      if (attempt === 1) {
        return {
          failure: {
            status: response.status,
            error
          }
        };
      }
    } catch (error) {
      if (attempt === 1) {
        return {
          failure: {
            error: error instanceof Error ? error.message : "Jikan request failed"
          }
        };
      }
    }

    await delay(220);
  }

  return { failure: { error: "Jikan request failed" } };
}

async function searchAniList(query: string): Promise<{ data?: unknown; failure?: UpstreamFailure }> {
  const gql = `
    query ($search: String) {
      Page(page: 1, perPage: 1) {
        media(search: $search, type: ANIME, sort: POPULARITY_DESC) {
          id
          idMal
          title {
            romaji
            english
          }
          description(asHtml: false)
          averageScore
          seasonYear
          siteUrl
          coverImage {
            large
          }
          genres
        }
      }
    }
  `;

  try {
    const response = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify({ query: gql, variables: { search: query } }),
      next: { revalidate: 3600 }
    });

    if (!response.ok) {
      const error = await parseError(response, "AniList request failed");
      return {
        failure: {
          status: response.status,
          error
        }
      };
    }

    const payload = await response.json();
    const media = payload?.data?.Page?.media?.[0];

    if (!media) {
      return { data: { data: [] } };
    }

    const normalized = {
      data: [
        {
          mal_id: media.idMal ?? 0,
          title: media.title?.romaji || media.title?.english || "Unknown title",
          title_english: media.title?.english || undefined,
          synopsis: media.description || undefined,
          year: media.seasonYear || undefined,
          score:
            typeof media.averageScore === "number"
              ? Number((media.averageScore / 10).toFixed(1))
              : undefined,
          url: media.siteUrl || `https://anilist.co/anime/${media.id}`,
          images: {
            jpg: {
              image_url: media.coverImage?.large || undefined
            }
          },
          genres: (media.genres || []).map((name: string) => ({ name }))
        }
      ]
    };

    return { data: normalized };
  } catch (error) {
    return {
      failure: {
        error: error instanceof Error ? error.message : "AniList request failed"
      }
    };
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("query")?.trim();

  if (!query) {
    return NextResponse.json({ error: "Missing query" }, { status: 400 });
  }

  const jikan = await searchJikan(query);
  if (jikan.data) {
    return NextResponse.json(jikan.data);
  }

  const anilist = await searchAniList(query);
  if (anilist.data) {
    return NextResponse.json(anilist.data);
  }

  return NextResponse.json(
    {
      error: "Anime search providers are currently unavailable.",
      providers: {
        jikan: jikan.failure,
        anilist: anilist.failure
      }
    },
    { status: 502 }
  );
}
