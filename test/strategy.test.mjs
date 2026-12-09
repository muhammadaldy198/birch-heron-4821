import assert from 'node:assert/strict';
import { BotState } from '../vendor/makefun-bot.ts';
import { SlateStrategy } from '../strategy.ts';

const MINT = '11111111111111111111111111111111';
const MINT2 = '22222222222222222222222222222222';

function hello() {
  return {
    type: 'hello', protocol: 'agent-fun/replay/v2', seed: '7',
    universe: { program: '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', quote: 'SOL', mayhem: 'excluded', exclude_cashback: true, sample: { hash: 'sha256', modulus: 16, residue: 15 } },
    capital: { lamports: '10000000000' },
    caps: { max_open_positions: 5, max_order_bps_of_real_reserve: 100, max_orders_per_batch: 16, shorts: false, leverage: false },
    latency_slots: 2,
    fees: { protocol_bps_fallback: 95, creator_bps_fallback: 30, base_fee_lamports: '5000', priority_fee_lamports: '100000', failed_tx_bps: 200 },
  };
}

function batch(seq, slot, events, account, fills = []) {
  return { type: 'batch', seq, slot, events, marks: [], fills, account };
}

function create(mint, slot) {
  return { event: 'CreateEvent', mint, slot, virtual_token_reserves: '1000000000000', virtual_quote_reserves: '30000000000', real_token_reserves: '1000000000000', real_quote_reserves: '0' };
}

function trade(mint, slot, isBuy, sol, seq, priceSol = '35000000000') {
  return { event: 'TradeEvent', mint, slot, chain_seq: seq, is_buy: isBuy, sol_amount: String(sol), token_amount: '1000000', virtual_token_reserves: '1000000000000', virtual_quote_reserves: priceSol, real_token_reserves: '999000000000', real_sol_reserves: '3000000000', real_quote_reserves: '35000000000', user: 'DefaultUseraaaaaaaaaaaaaaaaaaaaa' };
}

function emptyAccount() { return { cash_lamports: '10000000000', positions: [] }; }

// 1) Weak flow (mostly sells, collapsed price) must not buy.
{
  const s = new BotState(hello()); const st = new SlateStrategy();
  s.applyBatch(batch(0, 100, [create(MINT, 100)], emptyAccount()));
  const evs = [];
  for (let i = 0; i < 9; i++) evs.push(trade(MINT, 110 + i, false, 1_000_000_000, i, '5000000000'));
  evs.push(trade(MINT, 130, true, 100_000_000, 9, '5000000000'));
  const b = batch(1, 131, evs, emptyAccount());
  s.applyBatch(b);
  const orders = st.onBatch(s, b);
  assert.equal(orders.filter(o => o.side === 'buy').length, 0, 'weak flow must not buy');
  console.log('ok weak flow no buy');
}

// 2) Strong early flow buys once with the fixed stake.
{
  const s = new BotState(hello()); const st = new SlateStrategy();
  s.applyBatch(batch(0, 100, [create(MINT, 100)], emptyAccount()));
  const evs = [];
  for (let i = 0; i < 15; i++) { const t = trade(MINT, 110 + i, true, 2_000_000_000, i, '33000000000'); t.user = 'User' + i + 'aaaaaaaaaaaaaaaaaaaaaaaaaa'; evs.push(t); }
  const b = batch(1, 131, evs, emptyAccount());
  s.applyBatch(b);
  const orders = st.onBatch(s, b);
  const buys = orders.filter(o => o.side === 'buy');
  assert.equal(buys.length, 1, 'qualified coin buys once');
  assert.equal(buys[0].quote_lamports, 50_000_000n, 'fixed 0.05 SOL stake');
  console.log('ok qualified coin buys fixed stake');
}

// 3) Stop loss sells the whole position.
{
  const s = new BotState(hello()); const st = new SlateStrategy();
  const acct = { cash_lamports: '9900000000', positions: [{ mint: MINT, token_amount: '1000000000', cost_lamports: '50000000' }] };
  s.applyBatch(batch(0, 100, [create(MINT, 100), trade(MINT, 110, true, 3_000_000_000, 0, '33000000000')], emptyAccount()));
  const b1 = batch(1, 120, [], acct); s.applyBatch(b1); st.onBatch(s, b1);
  // price collapses: virtual quote 33 SOL -> 15 SOL per same token reserve => pnl about -55%
  const b2 = batch(2, 140, [trade(MINT, 139, false, 1, 1, '15000000000')], acct);
  s.applyBatch(b2);
  const orders = st.onBatch(s, b2);
  const sells = orders.filter(o => o.side === 'sell');
  assert.equal(sells.length, 1, 'stop loss sells');
  assert.equal(sells[0].token_amount, 1_000_000_000n, 'stop loss sells all');
  console.log('ok stop loss sells all');
}

// 4) At 2x sell half, then trailing exit sells the rest after a peak drop.
{
  const s = new BotState(hello()); const st = new SlateStrategy();
  const acct = { cash_lamports: '9900000000', positions: [{ mint: MINT, token_amount: '1000000000', cost_lamports: '50000000' }] };
  s.applyBatch(batch(0, 100, [create(MINT, 100), trade(MINT, 110, true, 3_000_000_000, 0, '33000000000')], emptyAccount()));
  const b1 = batch(1, 120, [], acct); s.applyBatch(b1); st.onBatch(s, b1);
  // double price: 33 -> 66 (entry cost price ~0.05 SOL per 1e9 tokens; quote/token now 0.066) => >2x vs cost
  const b2 = batch(2, 140, [trade(MINT, 139, true, 1, 1, '49500000000')], acct);
  s.applyBatch(b2);
  let orders = st.onBatch(s, b2);
  let sells = orders.filter(o => o.side === 'sell');
  assert.equal(sells.length, 1, 'half take profit at 1.5x');
  assert.equal(sells[0].token_amount, 500_000_000n, 'half position sold');
  // peak was 2x+, now drops 40% from peak to 1.2x entry => trailing sell rest
  const acct2 = { cash_lamports: '10100000000', positions: [{ mint: MINT, token_amount: '500000000', cost_lamports: '25000000' }] };
  const b3 = batch(3, 160, [trade(MINT, 159, true, 1, 2, '82500000000')], acct2);
  s.applyBatch(b3);
  orders = st.onBatch(s, b3);
  sells = orders.filter(o => o.side === 'sell');
  assert.equal(sells.length, 1, 'second take profit sells rest');
  assert.equal(sells[0].token_amount, 500_000_000n, 'remaining half sold');
  console.log('ok take profit half then trailing exit');
}


// 5) One whale faking volume (single buyer) must not buy in v2.
{
  const s = new BotState(hello()); const st = new SlateStrategy();
  s.applyBatch(batch(0, 100, [create(MINT, 100)], emptyAccount()));
  const evs = [];
  for (let i = 0; i < 15; i++) evs.push(trade(MINT, 110 + i, true, 2_000_000_000, i, '33000000000'));
  const b = batch(1, 131, evs, emptyAccount());
  s.applyBatch(b);
  const orders = st.onBatch(s, b);
  assert.equal(orders.filter(o => o.side === 'buy').length, 0, 'single-buyer volume must not buy');
  console.log('ok single buyer rejected');
}

console.log('ALL TESTS PASSED');
