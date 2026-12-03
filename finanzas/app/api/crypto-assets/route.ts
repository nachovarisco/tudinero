import { NextRequest, NextResponse } from "next/server";

type CryptoAsset = { id: string; symbol: string; name: string; rank: number | null };

const POPULAR_ASSETS: CryptoAsset[] = [
  { id: "bitcoin", symbol: "btc", name: "Bitcoin", rank: 1 },
  { id: "ethereum", symbol: "eth", name: "Ethereum", rank: 2 },
  { id: "tether", symbol: "usdt", name: "Tether", rank: 3 },
  { id: "solana", symbol: "sol", name: "Solana", rank: 6 },
  { id: "binancecoin", symbol: "bnb", name: "BNB", rank: 4 },
  { id: "ripple", symbol: "xrp", name: "XRP", rank: 5 },
  { id: "usd-coin", symbol: "usdc", name: "USDC", rank: 7 },
  { id: "dogecoin", symbol: "doge", name: "Dogecoin", rank: 8 },
];

export async function GET(request: NextRequest) {
  const query = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 60);
  if (query.length < 2) return NextResponse.json({ assets: POPULAR_ASSETS, provider: "popular" });

  try {
    const response = await fetch(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(query)}`, {
      next: { revalidate: 300 },
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error(`CoinGecko respondió ${response.status}`);
    const data = await response.json() as { coins?: Array<{ id?: string; symbol?: string; name?: string; market_cap_rank?: number | null }> };
    const assets = (data.coins ?? [])
      .filter((coin) => coin.id && coin.symbol && coin.name)
      .map((coin) => ({
        id: coin.id as string,
        symbol: (coin.symbol as string).toLowerCase(),
        name: coin.name as string,
        rank: typeof coin.market_cap_rank === "number" ? coin.market_cap_rank : null,
      }))
      .sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER))
      .slice(0, 15);

    return NextResponse.json({ assets, provider: "CoinGecko" });
  } catch {
    const normalized = query.toLowerCase();
    const fallback = POPULAR_ASSETS.filter((asset) => asset.name.toLowerCase().includes(normalized) || asset.symbol.includes(normalized));
    return NextResponse.json({ assets: fallback, provider: "popular", warning: "La búsqueda no respondió; mostramos coincidencias populares." });
  }
}
