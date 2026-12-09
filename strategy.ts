// Slate strategy v2: quality filter on the first 15 trades (broad buyers,
// at least 20 SOL of early volume, at least 80% buy share, price not already
// more than 2.5x its first trade), then fixed-stake entries with a hard
// stop, a half take-profit at 2x, a trailing stop, and a time exit.
// ponytail: thresholds are round numbers chosen from dev-window buckets, not
// fitted per coin; raise the volume bar if stress copies still lose half.

import { LAMPORTS_PER_SOL } from './vendor/makefun-bot.ts';

const STAKE = LAMPORTS_PER_SOL / 20n; // 0.05 SOL per position
const WINDOW = 15;
const MIN_BUYERS = 8;
const MIN_VOL = 20_000_000_000n; // 20 SOL traded in the first 15 trades
const MIN_BUY_SHARE_BPS = 8000; // >=80% of early SOL volume from buys
const MAX_RUNUP_BPS = 25000; // price at decision at most 2.5x first-trade price
const MIN_REAL_SOL = 1_000_000_000n;
const SLIP_BPS = 1500;
const STOP_BPS = 4500;
const TP_BPS = 10000;
const TRAIL_BPS = 3500;
const MAX_HOLD_SLOTS = 20000;

function priceOf(curve) {
  if (!curve || curve.virtual_token_reserves === 0n) return null;
  if (curve.virtual_token_reserves > (1n << 62n)) return null;
  return (curve.virtual_quote_reserves * 1000000000000n) / curve.virtual_token_reserves;
}

export class SlateStrategy {
  constructor() {
    this.seen = new Map(); // mint -> {trades, buy, sell, buyers:Set, decided, firstPrice}
    this.pos = new Map(); // mint -> {cost, entryPrice, peak, halved, enteredSlot}
  }

  onBatch(state, batch) {
    const caps = state.hello.caps;
    const tx = state.txFeeLamports();
    const orders = [];
    let free = state.freeCashLamports();
    let slots = caps.max_open_positions - state.committedPositionCount();

    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        if (!this.seen.has(e.mint)) this.seen.set(e.mint, { trades: 0, buy: 0n, sell: 0n, buyers: new Set(), decided: false, firstPrice: null });
        continue;
      }
      if (e.event !== 'TradeEvent') continue;
      let rec = this.seen.get(e.mint);
      if (!rec) { rec = { trades: 0, buy: 0n, sell: 0n, buyers: new Set(), decided: false, firstPrice: null }; this.seen.set(e.mint, rec); }
      if (rec.decided) continue;
      rec.trades += 1;
      const sol = BigInt(e.sol_amount);
      if (e.is_buy) { rec.buy += sol; rec.buyers.add(e.user); } else rec.sell += sol;
      const curve = state.curves.get(e.mint);
      if (rec.firstPrice === null && curve) rec.firstPrice = priceOf(curve);
      if (rec.trades < WINDOW) continue;
      rec.decided = true;
      if (!curve || curve.complete) continue;
      const total = rec.buy + rec.sell;
      if (total < MIN_VOL) continue;
      if (rec.buyers.size < MIN_BUYERS) continue;
      const buyShareBps = Number((rec.buy * 10000n) / total);
      if (buyShareBps < MIN_BUY_SHARE_BPS) continue;
      const now = priceOf(curve);
      if (!now || !rec.firstPrice) continue;
      const runupBps = Number(((now - rec.firstPrice) * 10000n) / rec.firstPrice);
      if (runupBps > MAX_RUNUP_BPS) continue;
      if (curve.real_quote_reserves < MIN_REAL_SOL) continue;
      const cap = state.maxBuyLamports(e.mint);
      if (cap < STAKE / 2n) continue;
      const amount = cap < STAKE ? cap : STAKE;
      if (orders.length >= caps.max_orders_per_batch || slots <= 0 || free < amount + tx) continue;
      orders.push({ side: 'buy', mint: e.mint, quote_lamports: amount, max_slippage_bps: SLIP_BPS });
      free -= amount + tx;
      slots -= 1;
      this.pos.set(e.mint, { cost: amount, entryPrice: now, peak: now, halved: false, enteredSlot: batch.slot });
    }

    for (const f of batch.fills) {
      if (f.status !== 'filled') continue;
      const p = this.pos.get(f.mint);
      if (f.side === 'buy' && p && BigInt(f.token_amount) > 0n) {
        p.cost = BigInt(f.quote_lamports);
        p.entryPrice = (p.cost * 1000000000000n) / BigInt(f.token_amount);
        p.peak = p.entryPrice;
        p.enteredSlot = f.slot;
      }
    }

    for (const [mint, holding] of state.positions) {
      let p = this.pos.get(mint);
      if (!p) {
        const curve = state.curves.get(mint);
        p = { cost: holding.cost_lamports, entryPrice: priceOf(curve), peak: priceOf(curve), halved: false, enteredSlot: batch.slot };
        this.pos.set(mint, p);
      }
      if (orders.length >= caps.max_orders_per_batch) break;
      const curve = state.curves.get(mint);
      const price = priceOf(curve);
      if (!price || !p.entryPrice) continue;
      if (price > p.peak) p.peak = price;
      const qty = holding.token_amount;
      const retBps = Number(((price - p.entryPrice) * 10000n) / p.entryPrice);
      let frac = null;
      const heldSlots = batch.slot - (p.enteredSlot ?? batch.slot);
      if (retBps <= -STOP_BPS) frac = 'all';
      else if (!p.halved && retBps >= TP_BPS) frac = 'half';
      else if (p.halved && p.peak > p.entryPrice) {
        const drawBps = Number(((p.peak - price) * 10000n) / p.peak);
        if (drawBps >= TRAIL_BPS) frac = 'all';
      }
      if (!frac && heldSlots > MAX_HOLD_SLOTS) frac = 'all';
      if (!frac) continue;
      const amount = frac === 'half' ? qty / 2n : qty;
      if (amount === 0n) continue;
      orders.push({ side: 'sell', mint, token_amount: amount, max_slippage_bps: SLIP_BPS });
      if (frac === 'half') p.halved = true; else this.pos.delete(mint);
    }

    return orders;
  }
}
