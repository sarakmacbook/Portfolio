import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  CEX_PROVIDERS,
  PRICE_PROVIDERS,
  describePriceSource,
  fetchMarketPrice,
  fetchPreferredMarketPrice,
  parsePriceSource,
  priceLookupSymbol,
  providerOrder,
} from "../src/lib/market-prices";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** Minimal JSON response for the public order books the providers call. */
function json(payload: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => payload } as unknown as Response;
}

/** Routes a fake response by URL so a test can decide which exchanges answer. */
function stubFetch(handler: (url: string) => Response | null) {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    const response = handler(url);
    if (response) return response;
    return json({}, false, 404);
  }) as typeof fetch;
}

test("an asset's exchange is stored, normalised, and readable", () => {
  assert.deepEqual(CEX_PROVIDERS, ["bybit", "okx", "binance", "bitget", "coinbase", "kraken"]);
  assert.equal(parsePriceSource("binance"), "binance");
  assert.equal(parsePriceSource(" Binance "), "binance");
  assert.equal(parsePriceSource("dexscreener"), "dexscreener");
  // Anything unknown is "no preference" — never an error on an import or a form.
  assert.equal(parsePriceSource(""), "");
  assert.equal(parsePriceSource(null), "");
  assert.equal(parsePriceSource(undefined), "");
  assert.equal(parsePriceSource("binanse"), "");
  assert.equal(parsePriceSource(42), "");

  assert.equal(describePriceSource("okx"), "OKX");
  assert.equal(describePriceSource(""), "Auto (any exchange)");
  assert.equal(describePriceSource("nope"), "Auto (any exchange)");
});

test("a pinned exchange is tried first, then the rest, without losing any provider", () => {
  assert.deepEqual(providerOrder(""), [...PRICE_PROVIDERS]);
  const pinned = providerOrder("okx");
  assert.equal(pinned[0], "okx");
  assert.equal(pinned.length, PRICE_PROVIDERS.length);
  assert.deepEqual([...pinned].sort(), [...PRICE_PROVIDERS].sort());
});

test("the pinned exchange answers first and is reported back", async () => {
  const calls: string[] = [];
  stubFetch((url) => {
    calls.push(url);
    if (url.includes("api.binance.com")) return json({ bids: [["61234.00", "1"]], asks: [["61235.00", "1"]] });
    return json({ price: "1" });
  });

  const result = await fetchPreferredMarketPrice("binance", "btc", "USDT");
  assert.deepEqual(result, { price: 61_234.5, provider: "binance" });
  assert.equal(calls.length, 1, "the pinned exchange answers on its own");
  assert.match(calls[0], /api\/v3\/depth\?symbol=BTCUSDT&limit=5/);
});

test("a pinned exchange that does not list the pair falls back to the others", async () => {
  const calls: string[] = [];
  stubFetch((url) => {
    calls.push(url);
    if (url.includes("api.binance.com")) return json({ msg: "Invalid symbol." }, false, 400);
    if (url.includes("api.bybit.com")) return json({ result: { b: [["0.5120", "10"]], a: [["0.5126", "12"]] } });
    return json({}, false, 404);
  });

  const result = await fetchPreferredMarketPrice("binance", "XYZ", "USDT");
  assert.equal(result.provider, "bybit");
  assert.equal(result.price, 0.5123);
  assert.ok(calls.some((url) => url.includes("api.binance.com")), "the pinned exchange was tried first");
  assert.ok(calls.indexOf(calls.find((url) => url.includes("api.binance.com"))!) < calls.length);
});

test("each centralized exchange quote is the midpoint of its best spot bid and ask", async () => {
  const cases = [
    {
      host: "api.bybit.com",
      body: { result: { b: [["99", "2"]], a: [["101", "3"]] } },
      expectedUrl: /category=spot&symbol=ETHUSDT&limit=1/,
    },
    {
      host: "www.okx.com",
      body: { data: [{ bids: [["99", "2"]], asks: [["101", "3"]] }] },
      expectedUrl: /instId=ETH-USDT&sz=1/,
    },
    {
      host: "api.exchange.coinbase.com",
      body: { bids: [["99", "2", 1]], asks: [["101", "3", 1]] },
      expectedUrl: /products\/ETH-USDT\/book\?level=1/,
    },
  ];
  for (const sample of cases) {
    let requested = "";
    stubFetch((url) => {
      if (url.includes(sample.host)) {
        requested = url;
        return json(sample.body);
      }
      return json({}, false, 404);
    });
    const provider = sample.host === "api.bybit.com" ? "bybit" : sample.host === "www.okx.com" ? "okx" : "coinbase";
    assert.equal(await fetchMarketPrice(provider, "ETH", "USDT"), 100);
    assert.match(requested, sample.expectedUrl);
  }
});

test("a malformed or crossed order book is rejected rather than recording a bogus price", async () => {
  stubFetch((url) => url.includes("api.binance.com")
    ? json({ bids: [["102", "1"]], asks: [["101", "1"]] })
    : json({}, false, 404));
  await assert.rejects(() => fetchMarketPrice("binance", "BTC", "USDT"), /crossed order book/);
});

test("without a preference any provider can answer, as before", async () => {
  stubFetch((url) => {
    if (url.includes("api.kraken.com")) {
      assert.match(url, /Depth\?pair=XBTUSDT&count=1/);
      return json({ result: { XXBTZUSDT: { bids: [["43210.00", "1", 0]], asks: [["43210.20", "1", 0]] } } });
    }
    return json({}, false, 503);
  });

  const result = await fetchPreferredMarketPrice("", "BTC", "USDT");
  assert.equal(result.provider, "kraken");
  assert.equal(result.price, 43_210.1);
});

test("no exchange pricing the symbol is a clear error, not a silent zero", async () => {
  stubFetch(() => json({}, false, 500));
  await assert.rejects(
    () => fetchPreferredMarketPrice("coinbase", "NOPE", "USD"),
    /No exchange returned a price for NOPE — Coinbase Exchange was tried first/,
  );
  await assert.rejects(() => fetchPreferredMarketPrice("", "NOPE"), /No exchange returned a price for NOPE/);
});

test("Bitget public order book provides a midpoint and rejects errors", async () => {
  let requested = "";
  stubFetch((url) => {
    requested = url;
    return json({ code: "00000", data: { bids: [["99", "2"]], asks: [["101", "3"]] } });
  });
  assert.equal(await fetchMarketPrice("bitget", "ETH", "USDT"), 100);
  assert.match(requested, /api\/v2\/spot\/market\/orderbook\?symbol=ETHUSDT&type=step0&limit=1/);
  stubFetch(() => json({ code: "40001", data: { bids: [["99"]], asks: [["101"]] } }));
  await assert.rejects(() => fetchMarketPrice("bitget", "ETH", "USDT"));
});

test("automatic pricing prioritizes exchange order books over DEX and falls back when needed", async () => {
  const calls: string[] = [];
  stubFetch((url) => {
    calls.push(url);
    if (url.includes("api.bitget.com")) return json({ code: "00000", data: { bids: [["99"]], asks: [["101"]] } });
    if (url.includes("dexscreener")) return json({ pairs: [{ baseToken: { symbol: "ETH" }, priceUsd: "150", liquidity: { usd: 1000 } }] });
    return json({}, false, 503);
  });
  assert.deepEqual(await fetchPreferredMarketPrice("", "ETH"), { price: 100, provider: "bitget" });
  assert.ok(!calls.some((url) => url.includes("dexscreener")));
  stubFetch((url) => url.includes("dexscreener")
    ? json({ pairs: [{ baseToken: { symbol: "ETH" }, priceUsd: "150", liquidity: { usd: 1000 } }] })
    : json({}, false, 503));
  assert.deepEqual(await fetchPreferredMarketPrice("", "ETH"), { price: 150, provider: "dexscreener" });
});

test("wrapped tickers price as their underlying coin", async () => {
  assert.equal(priceLookupSymbol("WBTC"), "BTC");
  assert.equal(priceLookupSymbol("btcb"), "BTC");
  assert.equal(priceLookupSymbol("WETH/USDT"), "ETH");
  assert.equal(priceLookupSymbol("STETH"), "ETH");
  assert.equal(priceLookupSymbol("MSOL"), "SOL");
  assert.equal(priceLookupSymbol("MATIC"), "POL");
  assert.equal(priceLookupSymbol("BTC"), "BTC");

  // Binance has no WETHUSDT book, but it does have ETHUSDT.
  const requested: string[] = [];
  stubFetch((url) => {
    requested.push(url);
    if (url.includes("api.binance.com") && url.includes("symbol=ETHUSDT")) {
      return json({ bids: [["2994.00", "1"]], asks: [["2995.00", "1"]] });
    }
    return json({}, false, 404);
  });
  assert.deepEqual(await fetchPreferredMarketPrice("", "WETH"), { price: 2_994.5, provider: "binance" });
  assert.ok(requested.some((url) => url.includes("symbol=ETHUSDT")));
  assert.ok(!requested.some((url) => url.includes("WETH")));
});

test("a transient 503 is retried once; a 400 is not", async () => {
  let attempts = 0;
  stubFetch((url) => {
    if (!url.includes("api.binance.com")) return json({}, false, 404);
    attempts += 1;
    return attempts === 1
      ? json({}, false, 503)
      : json({ bids: [["99", "1"]], asks: [["101", "1"]] });
  });
  assert.equal(await fetchMarketPrice("binance", "ETH", "USDT"), 100);
  assert.equal(attempts, 2);

  let missing = 0;
  stubFetch((url) => {
    if (!url.includes("api.binance.com")) return json({}, false, 404);
    missing += 1;
    return json({ msg: "Invalid symbol." }, false, 400);
  });
  await assert.rejects(() => fetchMarketPrice("binance", "NOPE", "USDT"));
  assert.equal(missing, 1, "an unlisted pair must not be retried");
});

test("a symbol with no USDT pair still prices from a Coinbase/Kraken USD book", async () => {
  stubFetch((url) => {
    if (url.includes("api.exchange.coinbase.com") && url.includes("USDT-USD")) {
      return json({ bids: [["0.9990", "1", 1]], asks: [["1.0010", "1", 1]] });
    }
    return json({}, false, 404);
  });
  // USDT/USDT does not exist on any exchange; USDT-USD on Coinbase does.
  assert.deepEqual(await fetchPreferredMarketPrice("", "USDT"), { price: 1.0, provider: "coinbase" });
});

test("DexScreener prefers a USDT-quoted pool over a deeper pool in another token", async () => {
  stubFetch((url) => {
    if (!url.includes("dexscreener")) return json({}, false, 503);
    return json({
      pairs: [
        { baseToken: { symbol: "ETH" }, quoteToken: { symbol: "WETH" }, priceUsd: "999", liquidity: { usd: 10_000 } },
        { baseToken: { symbol: "ETH" }, quoteToken: { symbol: "USDT" }, priceUsd: "3000", liquidity: { usd: 100 } },
      ],
    });
  });
  assert.deepEqual(await fetchPreferredMarketPrice("", "ETH"), { price: 3000, provider: "dexscreener" });
});

test("a race winner aborts the losing providers instead of retrying them", async () => {
  const calls: string[] = [];
  stubFetch((url) => {
    calls.push(url);
    if (url.includes("api.exchange.coinbase.com")) {
      return json({ bids: [["99", "1"]], asks: [["101", "1"]] });
    }
    return json({}, false, 503);
  });
  assert.deepEqual(await fetchPreferredMarketPrice("", "ETH"), { price: 100, provider: "coinbase" });
  const afterWin = calls.length;
  // Losers were in their retry back-off when the winner returned; they must
  // not fire a second attempt after the race has settled.
  await new Promise((resolve) => setTimeout(resolve, 450));
  assert.equal(calls.length, afterWin, "no losing provider retries after the race settles");
});
