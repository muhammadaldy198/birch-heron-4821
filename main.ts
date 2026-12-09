import { runBot } from './vendor/makefun-bot.ts';
import { SlateStrategy } from './strategy.ts';

const strategy = new SlateStrategy();

await runBot({
  onBatch(state, batch) {
    return strategy.onBatch(state, batch);
  },
});
