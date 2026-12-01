<?php

namespace App\Services;

use App\Models\FundPrice;
use App\Models\PolicyFund;
use DOMDocument;
use DOMElement;
use DOMXPath;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Throwable;

/**
 * Daily unit prices (NAVPU) of the PRULink **Peso** Funds, read from Pru Life UK's public fund prices page
 * (Dollar Funds are ignored, as the advisor asked), shown on the Fund Prices page the way Pru Life UK lists them.
 * Updated automatically: daily by the scheduler, and whenever the page is opened and the last check is a few hours old.
 */
final class FundPriceService
{
    public const SOURCE_URL = 'https://www.prulifeuk.com.ph/en/products/investment/prulink-funds/';

    /** Prices are posted by noon of the next working day; checking every 6 hours is plenty. */
    private const STALE_AFTER_HOURS = 6;

    private const CHECKED_KEY = 'fund_prices.checked_at';

    private const STATUS_KEY = 'fund_prices.status';

    /** "PRULink Global Market Navigator Fund" and "PRUlink Global MarketNavigator" → "globalmarketnavigator". */
    public static function key(string $name): string
    {
        $n = mb_strtolower(str_replace(["\u{200B}", "\u{00A0}"], ['', ' '], $name));
        // "PRULink", "PRUlink", "PRU Link" and OCR misreads like "PRUIlink" / "PRU1ink" are all the brand prefix.
        $n = preg_replace('/\bpru\s*[a-z0-9]{0,2}\s*[li1|]nk\b|\bfund\b/u', ' ', $n);

        return preg_replace('/[^a-z0-9]/', '', $n);
    }

    /**
     * The price of a fund named on a report: exact name match first, then the closest name within two letters
     * (OCR typos such as "Equlty"), so a misread name still finds its price.
     *
     * @param  Collection<string, FundPrice>  $latest  keyed by fund_key
     */
    public static function findPrice(string $fundName, Collection $latest): ?FundPrice
    {
        $key = self::key($fundName);
        if ($key === '') {
            return null;
        }
        if ($latest->has($key)) {
            return $latest->get($key);
        }
        $best = null;
        $bestDistance = PHP_INT_MAX;
        foreach ($latest as $k => $price) {
            $d = levenshtein($key, (string) $k);
            if ($d < $bestDistance) {
                [$best, $bestDistance] = [$price, $d];
            }
        }

        return $bestDistance <= 2 && strlen($key) >= 5 ? $best : null;
    }

    /** "25-Nov-26" → "2026-11-25". */
    private static function pageDate(string $s): ?string
    {
        $s = trim(str_replace("\u{200B}", '', $s));
        try {
            return Carbon::createFromFormat('!d-M-y', $s)->toDateString();
        } catch (Throwable) {
            return null;
        }
    }

    private static function text(DOMElement $el): string
    {
        return trim(preg_replace('/\s+/u', ' ', str_replace("\u{200B}", '', $el->textContent)));
    }

    /**
     * Reads the "PRULink Peso Funds" table of the page.
     *
     * @return array{dates: array{0: string, 1: string}, rows: array<int, array{name: string, key: string, risk: ?string, previous: float, latest: float, change: ?float}>}
     */
    public static function parsePesoTable(string $html): array
    {
        $doc = new DOMDocument;
        libxml_use_internal_errors(true);
        $doc->loadHTML('<?xml encoding="utf-8"?>'.$html, LIBXML_NONET | LIBXML_NOWARNING | LIBXML_NOERROR);
        libxml_clear_errors();
        $xp = new DOMXPath($doc);

        $heading = $xp->query("//h1[contains(., 'PRULink Peso Funds')] | //h2[contains(., 'PRULink Peso Funds')] | //h3[contains(., 'PRULink Peso Funds')] | //h4[contains(., 'PRULink Peso Funds')]")->item(0);
        if (! $heading) {
            throw new RuntimeException('The "PRULink Peso Funds" table was not found on the page.');
        }
        $table = $xp->query('following::table[1]', $heading)->item(0);
        if (! $table instanceof DOMElement) {
            throw new RuntimeException('The Peso Funds price table was not found.');
        }

        $dates = [];
        $rows = [];
        $risk = null;
        foreach ($xp->query('.//tr', $table) as $tr) {
            $ths = $xp->query('./th', $tr);
            if ($ths->length >= 3) {
                foreach ($ths as $th) {
                    if ($d = self::pageDate(self::text($th))) {
                        $dates[] = $d;
                    }
                }

                continue;
            }
            $tds = $xp->query('./td', $tr);
            if ($tds->length === 1) {
                $risk = self::text($tds->item(0)) ?: $risk; // Conservative / Moderate / Aggressive

                continue;
            }
            if ($tds->length < 3) {
                continue;
            }
            $name = self::text($tds->item(0));
            $previous = str_replace(',', '', self::text($tds->item(1)));
            $latest = str_replace(',', '', self::text($tds->item(2)));
            if ($name === '' || ! is_numeric($previous) || ! is_numeric($latest)) {
                continue;
            }
            $change = $tds->length > 3 ? self::text($tds->item(3)) : '';
            $rows[] = [
                'name' => $name,
                'key' => self::key($name),
                'risk' => $risk,
                'previous' => (float) $previous,
                'latest' => (float) $latest,
                'change' => preg_match('/(-?\d+(?:\.\d+)?)\s*%/', $change, $m) ? (float) $m[1] : null,
            ];
        }
        if (count($dates) < 2 || ! $rows) {
            throw new RuntimeException('The Peso Funds table could not be read (the page layout may have changed).');
        }

        return ['dates' => [$dates[0], $dates[1]], 'rows' => $rows];
    }

    /** Fetches the page and saves both price dates shown. Returns how many prices were saved. */
    public function refresh(): int
    {
        Cache::put(self::CHECKED_KEY, now()->toIso8601String(), now()->addDays(30));
        try {
            $res = Http::timeout(20)
                ->withUserAgent('AdvisorDesk/1.0 (private advisor CRM; reads the daily PRULink Peso fund prices once a day)')
                // On Windows, verify the site's certificate with the Windows certificate store (that PHP has no CA
                // bundle). Linux servers (Hostinger) use their own CA bundle.
                ->withOptions(PHP_OS_FAMILY === 'Windows' ? ['curl' => [CURLOPT_SSL_OPTIONS => CURLSSLOPT_NATIVE_CA]] : [])
                ->get(self::SOURCE_URL);
            if (! $res->successful()) {
                throw new RuntimeException("The fund prices page answered with HTTP {$res->status()}.");
            }
            $table = self::parsePesoTable($res->body());
        } catch (Throwable $e) {
            Cache::put(self::STATUS_KEY, ['ok' => false, 'message' => 'Could not update the fund prices: '.$e->getMessage()], now()->addDays(30));
            Log::warning('Fund prices refresh failed', ['error' => $e->getMessage()]);

            return 0;
        }

        [$previousDate, $latestDate] = $table['dates'];
        $saved = 0;
        foreach ($table['rows'] as $position => $r) {
            foreach ([[$previousDate, $r['previous'], null], [$latestDate, $r['latest'], $r['change']]] as [$date, $price, $change]) {
                $row = FundPrice::query()->where('fund_key', $r['key'])->whereDate('price_date', $date)->first()
                    ?? new FundPrice(['fund_key' => $r['key'], 'price_date' => $date]);
                if ($row->exists && $row->source === 'manual') {
                    continue; // a price typed by the advisor is kept
                }
                $row->fill(['fund_name' => $r['name'], 'risk_class' => $r['risk'], 'position' => $position, 'unit_price' => $price, 'daily_change_pct' => $change ?? $row->daily_change_pct, 'source' => 'website'])->save();
                $saved++;
            }
        }
        Cache::put(self::STATUS_KEY, ['ok' => true, 'message' => null], now()->addDays(30));

        return $saved;
    }

    /** Refreshes when the last check is older than a few hours; never throws (falls back to the saved prices). */
    public function refreshIfStale(): void
    {
        $checked = Cache::get(self::CHECKED_KEY);
        if (! $checked || Carbon::parse($checked)->lt(now()->subHours(self::STALE_AFTER_HOURS))) {
            $this->refresh();
        }
    }

    /** Latest saved price per fund. @return Collection<string, FundPrice> keyed by fund_key */
    public function latestByFund(): Collection
    {
        return FundPrice::query()->orderBy('price_date')->get()->keyBy('fund_key');
    }

    /**
     * A client's fund at today's price: units (from the last Policy Information Report) × the latest PRULink Peso Fund
     * price. Null when the fund has no Peso price (e.g. a Dollar Fund) or its units are unknown.
     *
     * @param  Collection<string, FundPrice>  $latest
     * @return array{latestUnitPrice: float, latestPriceDate: string, dailyChangePct: ?float, currentValueCents: int}|null
     */
    public static function currentValue(PolicyFund $f, Collection $latest): ?array
    {
        $price = self::findPrice($f->fund_name, $latest);
        if (! $price || $f->unit_balance === null) {
            return null;
        }

        return [
            'latestUnitPrice' => (float) $price->unit_price,
            'latestPriceDate' => $price->price_date->toDateString(),
            'dailyChangePct' => $price->daily_change_pct !== null ? (float) $price->daily_change_pct : null,
            'currentValueCents' => (int) round((float) $f->unit_balance * (float) $price->unit_price * 100),
        ];
    }

    /**
     * The Fund Prices page: the two latest price dates, the PRULink Peso Funds grouped by risk class in the website's
     * order, with both prices and the daily change, exactly as Pru Life UK lists them.
     *
     * @return array{dates: array<int, string>, groups: array<int, array{riskClass: string, funds: array}>, checkedAt: ?string, ok: bool, message: ?string, sourceUrl: string}
     */
    public function overview(): array
    {
        $status = Cache::get(self::STATUS_KEY, ['ok' => true, 'message' => null]);
        $dates = FundPrice::query()->select('price_date')->distinct()->orderByDesc('price_date')->limit(2)->pluck('price_date')
            ->map(fn ($d) => Carbon::parse($d)->toDateString())->reverse()->values();
        $groups = [];
        if ($dates->isNotEmpty()) {
            $latestDate = $dates->last();
            $previousDate = $dates->count() > 1 ? $dates->first() : null;
            $latest = FundPrice::query()->whereDate('price_date', $latestDate)->orderBy('position')->get();
            $previous = $previousDate ? FundPrice::query()->whereDate('price_date', $previousDate)->get()->keyBy('fund_key') : collect();
            foreach ($latest as $p) {
                $prev = $previous->get($p->fund_key);
                $risk = $p->risk_class ?: 'Other';
                $groups[$risk] ??= ['riskClass' => $risk, 'funds' => []];
                $groups[$risk]['funds'][] = [
                    'fundName' => $p->fund_name,
                    'previousPrice' => $prev ? (float) $prev->unit_price : null,
                    'latestPrice' => (float) $p->unit_price,
                    'dailyChangePct' => $p->daily_change_pct !== null ? (float) $p->daily_change_pct
                        : ($prev && (float) $prev->unit_price > 0 ? round(((float) $p->unit_price / (float) $prev->unit_price - 1) * 100, 2) : null),
                ];
            }
        }

        return [
            'dates' => $dates->all(),
            'groups' => array_values($groups),
            'checkedAt' => Cache::get(self::CHECKED_KEY),
            'ok' => (bool) $status['ok'],
            'message' => $status['message'],
            'sourceUrl' => self::SOURCE_URL,
        ];
    }
}
