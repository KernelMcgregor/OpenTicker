// The stocks plugin's default provider (docs/data-sources.md): Yahoo Finance's v8 chart, one
// request per symbol, spread across the interval by the SDK's stocks source. Stocks, ETFs,
// indexes (`^GSPC`) and coins (`BTC-USD`) all come from the same endpoint. Hosts and refresh limits
// are in plugin.json; the core keeps Yahoo to 1 request a second.
import { defineQuoteSource } from "@openticker/plugin-sdk/stocks";
import { yahoo } from "./yahoo";

export default defineQuoteSource({ id: "yahoo-stocks", provider: yahoo });
