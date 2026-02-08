import { NextResponse } from "next/server";

export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  if (!params.id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  const url = `https://api.jikan.moe/v4/anime/${params.id}`;
  const response = await fetch(url, { next: { revalidate: 3600 } });

  if (!response.ok) {
    return NextResponse.json({ error: "Jikan request failed" }, { status: 502 });
  }

  const data = await response.json();
  return NextResponse.json(data);
}
