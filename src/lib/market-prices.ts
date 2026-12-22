export const PRICE_PROVIDERS = ["bybit", "okx", "binance", "bitget", "coinbase", "kraken", "dexscreener"] as const;
export type PriceProvider = (typeof PRICE_PROVIDERS)[number];

/** Centralised exchanges with public spot order books — what a crypto asset can be pinned to. */
export const CEX_PROVIDERS = ["bybit", "okx", "binance", "bitget", "coinbase", "kraken"] as const;

export const PROVIDER_LABELS: Record<PriceProvider, string> = {
  bybit: "Bybit",
  okx: "OKX",
  binance: "Binance",
  bitget: "Bitget",
  coinbase: "Coinbase Exchange",
  kraken: "Kraken",
  dexscreener: "DexScreener (DEX)",
};

export function isPriceProvider(value: unknown): value is PriceProvider {
  return typeof value === "string" && (PRICE_PROVIDERS as readonly string[]).includes(value);
}

/**
 * The exchange stored on an asset. Blank means "no preference" — every provider
 * is tried, which is what assets created before this setting existed get.
 */
export function parsePriceSource(value: unknown): PriceProvider | "" {
  const normalised = String(value ?? "").trim().toLowerCase();
  return isPriceProvider(normalised) ? normalised : "";
}

/** Human wording for a stored source, e.g. "Binance" or "Auto (any exchange)". */
export function describePriceSource(value: unknown): string {
  const source = parsePriceSource(value);
  return source ? PROVIDER_LABELS[source] : "Auto (any exchange)";
}

/**
 * Providers to try for one asset, in order: the pinned exchange first, then the
 * others. A pinned exchange that does not list the symbol never blocks a refresh.
 */
export function providerOrder(preferred: PriceProvider | ""): PriceProvider[] {
  if (!preferred) return [...PRICE_PROVIDERS];
  return [preferred, ...PRICE_PROVIDERS.filter((provider) => provider !== preferred)];
}

function baseSymbol(value: string) {
  return value.trim().toUpperCase().split(/[\/-]/)[0].replace(/[^A-Z0-9]/g, "");
}

/**
 * Wrapped / rebranded tickers price as their underlying coin. Exchanges list
 * `BTCUSDT`, not `WBTCUSDT` or `BTCB`, so a wallet-imported WETH/BTCB holding
 * used to fall through every centralised book and rely on the DexScreener
 * fuzzy search alone. The wallet scanner already aliased these when pricing a
 * scan; the refresh path now shares the same map.
 */
const WRAPPED_PRICE_ALIASES: Record<string, string> = {
  WBTC: "BTC",
  BTCB: "BTC",
  CBBTC: "BTC",
  WETH: "ETH",
  STETH: "ETH",
  MSOL: "SOL",
  JITOSOL: "SOL",
  MATIC: "POL",
};

export function priceLookupSymbol(rawSymbol: string): string {
  const symbol = baseSymbol(rawSymbol);
  return WRAPPED_PRICE_ALIASES[symbol] ?? symbol;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One retry for transient failures (rate limits, 5xx, network/timeout drops).
 * A 4xx means the pair does not exist on that exchange — retrying would only
 * waste the one call that should go to the next provider. A single 300ms
 * back-off keeps a flaky provider from zeroing a whole refresh run.
 */
async function getJson(url: string, externalSignal?: AbortSignal) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (externalSignal?.aborted) throw new DOMException("Aborted", "AbortError");
    let response: Response;
    try {
      response = await fetch(url, {
        cache: "no-store",
        headers: { Accept: "application/json", "User-Agent": "Portfolio/1.0" },
        signal: externalSignal ? AbortSignal.any([AbortSignal.timeout(8000), externalSignal]) : AbortSignal.timeout(8000),
      });
    } catch (error) {
      if (externalSignal?.aborted) throw error;
      if (attempt === 0) {
        await sleep(300);
        continue;
      }
      throw error;
    }
    if (response.ok) return response.json() as Promise<any>;
    if ((response.status === 429 || response.status >= 500) && attempt === 0 && !externalSignal?.aborted) {
      await sleep(300);
      continue;
    }
    throw new Error(`Exchange returned ${response.status}`);
  }
  throw new Error("Exchange returned no response");
}

function validPrice(value: unknown) {
  const price = Number(value);
  if (!Number.isFinite(price) || price <= 0) throw new Error("No valid market price returned");
  return price;
}

/** Calculate a neutral spot mark from the top of an order book. */
function midPrice(bid: unknown, ask: unknown) {
  const bestBid = validPrice(bid);
  const bestAsk = validPrice(ask);
  if (bestAsk < bestBid) throw new Error("Exchange returned a crossed order book");
  return (bestBid + bestAsk) / 2;
}

function krakenPair(symbol: string, quote: "USD" | "USDT") {
  const normalized = quote === "USD" ? "USD" : "USDT";
  // Kraken uses XBT for BTC in its pair identifiers.
  return `${symbol === "BTC" ? "XBT" : symbol}${normalized}`;
}

/**
 * Read the midpoint of the best bid and ask in a public spot order book.
 * Order books are public market data; an API key is not required or sent.
 * A midpoint avoids valuing a holding using only the last trade, which may be
 * stale or far from the current market. DexScreener remains a DEX fallback.
 */
export async function fetchMarketPrice(
  provider: PriceProvider,
  rawSymbol: string,
  quote: "USD" | "USDT",
  signal?: AbortSignal,
) {
  const symbol = priceLookupSymbol(rawSymbol);
  const marketQuote = quote === "USD" ? "USDT" : quote;

  switch (provider) {
    case "bybit": {
      const data = await getJson(`https://api.bybit.com/v5/market/orderbook?category=spot&symbol=${symbol}${marketQuote}&limit=1`, signal);
      const book = data?.result;
      return midPrice(book?.b?.[0]?.[0], book?.a?.[0]?.[0]);
    }
    case "okx": {
      const data = await getJson(`https://www.okx.com/api/v5/market/books?instId=${symbol}-${marketQuote}&sz=1`, signal);
      const book = data?.data?.[0];
      return midPrice(book?.bids?.[0]?.[0], book?.asks?.[0]?.[0]);
    }
    case "binance": {
      const data = await getJson(`https://api.binance.com/api/v3/depth?symbol=${symbol}${marketQuote}&limit=5`, signal);
      return midPrice(data?.bids?.[0]?.[0], data?.asks?.[0]?.[0]);
    }
    case "bitget": {
      const data = await getJson(`https://api.bitget.com/api/v2/spot/market/orderbook?symbol=${symbol}${marketQuote}&type=step0&limit=1`, signal);
      if (data?.code !== "00000") throw new Error("Bitget order book unavailable");
      return midPrice(data?.data?.bids?.[0]?.[0], data?.data?.asks?.[0]?.[0]);
    }
    case "coinbase": {
      const pairQuote = quote === "USDT" ? "USDT" : "USD";
      const data = await getJson(`https://api.exchange.coinbase.com/products/${symbol}-${pairQuote}/book?level=1`, signal);
      return midPrice(data?.bids?.[0]?.[0], data?.asks?.[0]?.[0]);
    }
    case "kraken": {
      const pair = krakenPair(symbol, quote);
      const data = await getJson(`https://api.kraken.com/0/public/Depth?pair=${pair}&count=1`, signal);
      const book = data?.result && Object.values(data.result)[0] as any;
      return midPrice(book?.bids?.[0]?.[0], book?.asks?.[0]?.[0]);
    }
    case "dexscreener": {
      const data = await getJson(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(`${symbol} ${quote}`)}`, signal);
      const pairs = Array.isArray(data?.pairs) ? data.pairs : [];
      const matches = pairs
        .filter((pair: any) => pair?.baseToken?.symbol?.toUpperCase() === symbol && pair?.priceUsd)
        .sort((a: any, b: any) => Number(b?.liquidity?.usd || 0) - Number(a?.liquidity?.usd || 0));
      // The search is fuzzy and returns pools against every token; a USDT/USD
      // quoted pool is the one comparable to the exchange books above, so it
      // wins over a deeper pool quoted in some other token.
      const usdQuoted = matches.filter((pair: any) =>
        ["USDT", "USD"].includes(String(pair?.quoteToken?.symbol ?? "").toUpperCase()),
      );
      return validPrice((usdQuoted[0] ?? matches[0])?.priceUsd);
    }
  }
}

/**
 * Best price for one asset, starting at the exchange stored on it.
 *
 * A pinned exchange is tried first, on its own, so the price really comes from
 * the market the user chose. If that exchange does not list the pair (or is
 * briefly down) the remaining providers are raced in parallel, so a stale
 * holding never blocks on six timeouts in a row. If no USDT book lists the
 * pair, Coinbase/Kraken USD books are tried before the DEX search, which
 * only answers for symbols no centralised exchange lists. The provider that
 * answered is returned so screens can say where a price came from instead of
 * guessing.
 */
export async function fetchPreferredMarketPrice(
  preferred: PriceProvider | "",
  rawSymbol: string,
  quote: "USD" | "USDT" = "USDT",
): Promise<{ price: number; provider: PriceProvider }> {
  const attempt = async (provider: PriceProvider, attemptQuote: "USD" | "USDT" = quote, signal?: AbortSignal) => ({
    provider,
    price: await fetchMarketPrice(provider, rawSymbol, attemptQuote, signal),
  });
  // Race providers, then abort the losers: Promise.any alone leaves their
  // requests (and retries) running after the winner is already back.
  const race = async (providers: PriceProvider[], attemptQuote: "USD" | "USDT" = quote) => {
    const controller = new AbortController();
    try {
      return await Promise.any(providers.map((provider) => attempt(provider, attemptQuote, controller.signal)));
    } finally {
      controller.abort();
    }
  };
  // Promise.any rejects with an AggregateError; callers want one plain sentence.
  const unavailable = () => {
    const symbol = baseSymbol(rawSymbol) || "this symbol";
    return new Error(
      preferred
        ? `No exchange returned a price for ${symbol} — ${PROVIDER_LABELS[preferred]} was tried first`
        : `No exchange returned a price for ${symbol}`,
    );
  };

  // An explicitly selected provider wins. Otherwise prioritize exchange order
  // books; a fast DEX search must not beat a valid centralized market quote.
  if (preferred) {
    try {
      return await attempt(preferred);
    } catch {
      // Try the remaining centralized order books before the DEX fallback.
    }
  }
  const exchanges = CEX_PROVIDERS.filter((provider) => provider !== preferred);
  try {
    return await race(exchanges);
  } catch {
    // Try the remaining centralized order books before the DEX fallback.
  }
  // Symbols with no USDT pair still trade against USD on Coinbase and Kraken
  // (USDT itself among them: every exchange's USDT book is USDT-something
  // else, so USDT/USDT does not exist). The other providers map USD back to
  // USDT, so only these two are worth a second race.
  if (quote !== "USD") {
    const usdProviders = CEX_PROVIDERS.filter(
      (provider) => provider === "coinbase" || provider === "kraken",
    );
    try {
      return await race(usdProviders, "USD");
    } catch {
      // Fall through to the DEX search.
    }
  }
  if (preferred !== "dexscreener") {
    try {
      return await attempt("dexscreener");
    } catch {
      // Preserve the existing price when no source provides a quote.
    }
  }
  throw unavailable();
}
