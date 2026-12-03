import { NextRequest, NextResponse } from "next/server";

const COINGECKO_IDS: Record<string, string> = {
  BTC: "bitcoin",
  ETH: "ethereum",
  SOL: "solana",
};

async function getFiatQuote(symbol: string) {
  const tipo = symbol === "USD_ARS_BLUE" ? "blue" : "oficial";
  const response = await fetch(`https://dolarapi.com/v1/dolares/${tipo}`, {
    next: { revalidate: 300 },
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`DolarAPI respondió ${response.status}`);
  const data = await response.json();
  const venta = Number(data?.venta);
  if (!Number.isFinite(venta) || venta <= 0) throw new Error("Cotización fiat sin datos válidos");
  return {
    provider: tipo === "oficial" ? "DolarAPI - dólar oficial" : "DolarAPI - dólar blue",
    symbol,
    currency: "ARS",
    price: venta,
    updatedAt: typeof data?.fechaActualizacion === "string" ? data.fechaActualizacion : null,
    error: null,
  };
}

async function findCoinId(symbol: string, name?: string) {
  const query = name?.trim() || symbol;
  const response = await fetch(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(query)}`, {
    next: { revalidate: 3600 },
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`CoinGecko respondió ${response.status}`);
  const data = await response.json() as { coins?: Array<{ id?: string; symbol?: string; name?: string; market_cap_rank?: number | null }> };
  const coins = (data.coins ?? []).filter((coin) => coin.id && coin.symbol && coin.name);
  const exact = coins.find((coin) => coin.symbol?.toUpperCase() === symbol && (!name || coin.name?.toLowerCase() === name.toLowerCase()));
  const symbolMatch = coins.find((coin) => coin.symbol?.toUpperCase() === symbol);
  return exact?.id ?? symbolMatch?.id ?? coins[0]?.id ?? null;
}

async function getCryptoQuote(symbol: string, currency: string, coinId?: string, name?: string) {
  const quoteCurrency = currency === "ARS" ? "ars" : "usd";

  try {
    const id = COINGECKO_IDS[symbol] ?? coinId ?? await findCoinId(symbol, name);
    if (!id) throw new Error("No encontramos el activo en CoinGecko.");
    const response = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=${quoteCurrency}&include_last_updated_at=true`,
      { next: { revalidate: 300 }, headers: { Accept: "application/json" } }
    );
    if (!response.ok) throw new Error(`CoinGecko respondió ${response.status}`);
    const data = await response.json();
    const price = Number(data?.[id]?.[quoteCurrency]);
    const unix = data?.[id]?.last_updated_at;
    if (!Number.isFinite(price) || price <= 0) throw new Error("CoinGecko no devolvió un precio válido");
    return { provider: "CoinGecko Demo", symbol, currency, price, updatedAt: unix ? new Date(unix * 1000).toISOString() : null, error: null };
  } catch (coinGeckoError) {
    if (symbol === "BTC" && currency === "USD") {
      try {
        const response = await fetch("https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT", {
          next: { revalidate: 300 }, headers: { Accept: "application/json" },
        });
        if (!response.ok) throw new Error(`Binance respondió ${response.status}`);
        const data = await response.json();
        const price = Number(data?.price);
        if (!Number.isFinite(price) || price <= 0) throw new Error("Binance no devolvió un precio válido");
        return { provider: "Binance pública", symbol, currency, price, updatedAt: new Date().toISOString(), error: null };
      } catch {
        return { provider: "manual", symbol, currency, price: null, updatedAt: null, error: "Los proveedores gratuitos no respondieron. Ingresá el precio real manualmente." };
      }
    }
    return { provider: "CoinGecko Demo", symbol, currency, price: null, updatedAt: null, error: coinGeckoError instanceof Error ? coinGeckoError.message : "No se pudo consultar la cotización." };
  }
}

export async function GET(request: NextRequest) {
  const symbol = (request.nextUrl.searchParams.get("symbol") || "BTC").toUpperCase();
  const currency = (request.nextUrl.searchParams.get("currency") || "USD").toUpperCase();
  const coinId = request.nextUrl.searchParams.get("id") || undefined;
  const name = request.nextUrl.searchParams.get("name") || undefined;

  if (symbol === "USD_ARS" || symbol === "USD_ARS_BLUE") {
    try {
      return NextResponse.json(await getFiatQuote(symbol));
    } catch (error) {
      return NextResponse.json({ provider: "manual", symbol, currency: "ARS", price: null, updatedAt: null, error: error instanceof Error ? error.message : "No se pudo consultar la cotización fiat." });
    }
  }

  if (!COINGECKO_IDS[symbol] && coinId && !/^[a-z0-9-]{1,80}$/i.test(coinId)) {
    return NextResponse.json({ provider: "manual", symbol, currency, price: null, updatedAt: null, error: "Este activo requiere ingreso manual." });
  }

  return NextResponse.json(await getCryptoQuote(symbol, currency, coinId, name));
}
