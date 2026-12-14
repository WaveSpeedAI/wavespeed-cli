import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { fetchUsageStats } from '../lib/api.js';
import { toIso } from '../lib/time.js';

const DAY_MS = 24 * 3600 * 1000;

/** The window `usage` asks for. The API keeps usage per UTC date and counts both end dates, so the default
 * "last 7 days" is the end date and the 6 UTC dates before it (not now minus 7 x 24 h, which spans 8 dates).
 * Without --until the end is now; without --since the start is 6 dates before the end's date. */
export function usageWindow(since: string | undefined, until: string | undefined, now: Date): { start: string; end: string } {
  const end = until ? toIso(until, true) : now.toISOString();
  const endDay = Date.parse(end.slice(0, 10) + 'T00:00:00Z');
  const start = since ? toIso(since) : new Date(endDay - 6 * DAY_MS).toISOString();
  if (Date.parse(start) > Date.parse(end)) {
    throw new Error(`--since (${start.slice(0, 10)}) is after --until (${end.slice(0, 10)}).`);
  }
  return { start, end };
}

export function registerUsage(program: Command): void {
  program
    .command('usage')
    .description('Usage statistics: spend, request counts, per-model breakdown (default: last 7 days)')
    .option('--since <time>', 'Start of the window (ISO or YYYY-MM-DD)')
    .option('--until <time>', 'End of the window (ISO or YYYY-MM-DD)')
    .option('--model <uuid>', 'Restrict to one model')
    .option('--json', 'Emit the raw stats as JSON')
    .action(async (opts: any) => {
      const spinner = !opts.json ? ora('Fetching usage…').start() : null;
      try {
        const { start, end } = usageWindow(opts.since, opts.until, new Date());

        const stats = await fetchUsageStats(start, end, opts.model);
        spinner?.stop();

        if (opts.json) {
          process.stdout.write(JSON.stringify(stats, null, 2) + '\n');
          return;
        }

        const s = stats.summary;
        const failed = s.failed_count;
        console.log();
        console.log(
          chalk.bold('Usage ') +
            chalk.gray(`${start.slice(0, 10)} → ${end.slice(0, 10)}`) +
            (opts.since || opts.until ? '' : chalk.gray('  · last 7d (widen with --since)')),
        );
        console.log();
        console.log('  ' + chalk.gray('total spend:   ') + chalk.green(`$${s.total_cost.toFixed(4)}`));
        console.log(
          '  ' +
            chalk.gray('requests:      ') +
            chalk.white(`${s.total_count}`) +
            chalk.gray(`  (${s.success_count} ok, ${failed} failed)`),
        );
        console.log();

        const models = [...(stats.per_model_usage ?? [])].sort((a, b) => b.total_cost - a.total_cost);
        if (models.length > 0) {
          console.log(chalk.bold('  By model'));
          for (const m of models.slice(0, 15)) {
            console.log(
              '    ' +
                chalk.cyan(m.model_uuid.padEnd(44)) +
                chalk.green(`$${m.total_cost.toFixed(4)}`.padStart(10)) +
                (m.total_count ? chalk.gray(`  ×${m.total_count}`) : '') +
                (m.failed_count ? chalk.gray(` (${m.failed_count} failed)`) : ''),
            );
          }
          if (models.length > 15) console.log(chalk.gray(`    … ${models.length - 15} more (use --json)`));
          console.log();
        }
      } catch (err: any) {
        spinner?.fail(err.message ?? String(err));
        if (opts.json) {
          process.stdout.write(JSON.stringify({ error: err.message ?? String(err) }, null, 2) + '\n');
        }
        process.exit(1);
      }
    });
}
